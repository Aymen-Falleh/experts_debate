"""Run the idea set through a live moderator API and score the debates.

    uv run python evals/run_eval.py --label baseline --limit 5
    uv run python evals/run_eval.py --compare evals/results/baseline.json evals/results/v2.json

Per debate: deterministic scores (length, availability, grounding) + an LLM-as-judge
(concreteness, non-redundancy, verdict grounding). Scores are attached to the debate's
Langfuse session when Langfuse is configured, and results are written to evals/results/.
"""

import argparse
import asyncio
import json
import sys
from pathlib import Path

import httpx
from evalkit import (
    JUDGE_SYSTEM,
    Judgement,
    compare,
    load_summary,
    summarize,
    to_results,
    transcript,
)
from langchain_core.prompts import ChatPromptTemplate

from app.scoring import compute_scores
from experts_shared.llm import get_chat_model
from experts_shared.structured import structured
from experts_shared.tracing import get_langfuse

HERE = Path(__file__).parent


def usable(row: dict) -> bool:
    """Every expert answered. Rows hit by rate limits would measure the quota, not the prompts."""
    return row["status"] == "completed" and row["scores"].get("availability_ratio") == 1.0


def save(label: str, rows: list[dict]) -> dict[str, float]:
    summary = summarize([r["scores"] for r in rows])
    out = HERE / "results" / f"{label}.json"
    out.parent.mkdir(exist_ok=True)
    out.write_text(json.dumps({"label": label, "summary": summary, "rows": rows}, indent=2))
    return summary


async def run_one(http: httpx.AsyncClient, item: dict, judge, max_wait: float) -> dict:
    r = await http.post("/api/debates", json={"idea_text": item["idea"]})
    r.raise_for_status()
    did = r.json()["id"]
    d: dict = {"status": "timeout"}
    try:
        async with asyncio.timeout(max_wait):
            while True:
                d = (await http.get(f"/api/debates/{did}")).json()
                if d["status"] in ("completed", "failed", "paused"):
                    break
                await asyncio.sleep(3)
    except TimeoutError:
        d["status"] = "timeout"
    scores: dict[str, float] = {"completed": 1.0 if d["status"] == "completed" else 0.0}
    if d["status"] == "completed":
        verdict = {"verdict": d["verdict"]} if d["verdict"] else None
        scores.update(compute_scores(to_results(d), verdict))
        j: Judgement = await judge.ainvoke({"t": transcript(d)})
        scores.update(
            judge_concreteness=j.concreteness / 5,
            judge_non_redundancy=j.non_redundancy / 5,
            judge_verdict_grounding=j.verdict_grounding / 5,
        )
    lf = get_langfuse()
    if lf:
        for name, value in scores.items():
            lf.create_score(name=f"eval.{name}", value=value, session_id=did, data_type="NUMERIC")
    return {"id": item["id"], "debate_id": did, "status": d["status"], "scores": scores}


async def main(args) -> None:
    items = json.loads((HERE / "ideas.json").read_text())[: args.limit]
    out = HERE / "results" / f"{args.label}.json"
    rows: list[dict] = []
    if args.resume and out.exists():
        rows = [r for r in json.loads(out.read_text())["rows"] if usable(r)]
        items = [i for i in items if i["id"] not in {r["id"] for r in rows}]
    summary = summarize([r["scores"] for r in rows])
    judge = ChatPromptTemplate.from_messages(
        [("system", JUDGE_SYSTEM), ("human", "{t}")]
    ) | structured(get_chat_model(temperature=0), Judgement)
    async with httpx.AsyncClient(base_url=args.api, timeout=30) as http:
        for n, item in enumerate(items):  # sequential, with pauses for the per-minute limits
            if n:
                await asyncio.sleep(args.pause)
            row = await run_one(http, item, judge, args.timeout)
            print(f"{row['id']:<18}{row['status']:<11}{row['scores']}")
            rows.append(row)
            summary = save(args.label, rows)  # after every debate: quota is too scarce to lose
    lf = get_langfuse()
    if lf:
        lf.flush()
    print("\nSUMMARY", json.dumps(summary, indent=2), f"\nwritten to {out}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--api", default="http://localhost:8100")
    ap.add_argument("--label", default="baseline")
    ap.add_argument("--limit", type=int, default=12)
    ap.add_argument("--timeout", type=float, default=240)
    ap.add_argument("--pause", type=float, default=60, help="seconds between debates")
    ap.add_argument("--resume", action="store_true", help="only redo missing or rate-limited ideas")
    ap.add_argument("--compare", nargs=2, metavar=("A", "B"))
    a = ap.parse_args()
    if a.compare:
        print(compare(load_summary(a.compare[0]), load_summary(a.compare[1])))
        sys.exit(0)
    asyncio.run(main(a))
