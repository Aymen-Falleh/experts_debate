"""Pure helpers for the eval harness (kept separate so they are unit-testable offline)."""

import json
import statistics
from pathlib import Path
from typing import Any

from pydantic import BaseModel, Field

JUDGE_SYSTEM = (
    "You grade the quality of an expert panel's debate about a startup idea. "
    "concreteness: do positions give specific, checkable reasons instead of generic praise? "
    "non_redundancy: do experts add distinct points rather than repeat each other? "
    "verdict_grounding: does the final verdict follow from, and acknowledge, the debate? "
    "Score each 1 (poor) to 5 (excellent). Be strict."
)


class Judgement(BaseModel):
    concreteness: int = Field(ge=1, le=5)
    non_redundancy: int = Field(ge=1, le=5)
    verdict_grounding: int = Field(ge=1, le=5)
    rationale: str


def transcript(debate: dict[str, Any]) -> str:
    lines = [f"IDEA: {debate['idea_text']}"]
    for r in debate["rounds"]:
        for m in r["messages"]:
            lines.append(f"[round {r['round']}] {m['agent']}: {m['content'] or 'UNAVAILABLE'}")
    lines.append(f"VERDICT: {debate['verdict']}\nDISSENT: {debate['dissent_summary']}")
    return "\n".join(lines)


def to_results(debate: dict[str, Any]) -> list[dict[str, Any]]:
    """API shape -> the shape app.scoring.compute_scores expects."""
    return [
        {
            "agent": m["agent"],
            "round": r["round"],
            "availability": m["availability"],
            "position": m["position"],
            "grounding_used": m["grounding_used"],
        }
        for r in debate["rounds"]
        for m in r["messages"]
    ]


def summarize(rows: list[dict[str, float]]) -> dict[str, float]:
    keys = sorted({k for row in rows for k in row})
    return {k: round(statistics.mean(r[k] for r in rows if k in r), 3) for k in keys}


def compare(a: dict[str, float], b: dict[str, float]) -> str:
    out = [f"{'metric':<22}{'A':>8}{'B':>8}{'delta':>8}"]
    for k in sorted(set(a) | set(b)):
        x, y = a.get(k), b.get(k)
        d = f"{y - x:+.3f}" if x is not None and y is not None else "n/a"
        out.append(f"{k:<22}{x if x is not None else '-':>8}{y if y is not None else '-':>8}{d:>8}")
    return "\n".join(out)


def load_summary(path: str) -> dict[str, float]:
    return json.loads(Path(path).read_text())["summary"]
