"""Moderator LangGraph.

ingest -> select_agents -> [Send x N] call_agent -> end_round -> more rounds? Send again, with
       write_scene for the round that just ended
       -> synthesize, next to write_scene for the last round -> persist

A scene retells a finished round as a conversation. It runs beside the next step, so staging the
debate costs the user no waiting time.
"""

import asyncio
import logging
import operator
import re
from dataclasses import dataclass
from typing import Annotated, Any, TypedDict, cast

from langchain_core.language_models import BaseChatModel
from langchain_core.prompts import ChatPromptTemplate
from langgraph.graph import END, START, StateGraph
from langgraph.types import Send

from app.a2a_client import AgentGateway, CardInfo, QuotaExhaustedError
from app.repo import DebateRepo
from app.scene import SCENE_SYSTEM, closing_lines, write_scene
from experts_shared.cast import name_of
from experts_shared.evidence import cite, inherit, list_evidence, made_up, pool
from experts_shared.llm import QUOTA_ERRORS, ModelRecorder
from experts_shared.prompt_store import get_prompt_text
from experts_shared.schemas import Selection, Verdict
from experts_shared.structured import structured
from experts_shared.tracing import build_run_config

log = logging.getLogger(__name__)


def _with_stance(position: dict[str, Any]) -> str:
    stance = position.get("stance")
    return f"[{stance}] {position['summary']}" if stance else position["summary"]


class DebateError(Exception):
    """A failure whose message is written for the user and safe to show in the UI."""


class DebatePaused(DebateError):
    """Out of model quota. Everything answered so far is checkpointed, so it can be finished."""

    def __init__(self) -> None:
        super().__init__(
            "The free model quota is used up for now. Everything said so far is saved: "
            "finish this debate once the quota has refilled."
        )


class DebateState(TypedDict, total=False):
    debate_id: str
    idea: str
    links: list[str]
    candidates: dict[str, CardInfo]
    selected: list[str]
    current_round: int
    # reducer: parallel call_agent branches each append their own result
    results: Annotated[list[dict[str, Any]], operator.add]
    scenes: Annotated[list[dict[str, Any]], operator.add]  # {"round", "lines"}
    verdict: dict[str, Any]


def still_to_answer(state: DebateState) -> list[str]:
    """Selected experts without a result (answer or failure) in the current round."""
    done = {r["agent"] for r in state["results"] if r["round"] == state["current_round"]}
    return [a for a in state["selected"] if a not in done]


@dataclass
class Deps:
    llm: BaseChatModel
    gateway: AgentGateway
    agent_urls: dict[str, str]
    repo: DebateRepo
    max_rounds: int = 2
    agent_timeout: float = 30.0


SELECT_SYSTEM = (
    "You moderate an expert panel. Choose the 3-5 experts whose skills matter most for judging "
    "the idea; a real decision needs the customer, the money and the build covered. Only choose "
    "from the listed experts.\n\nExperts:\n{experts}"
)
SYNTH_SYSTEM = """\
You are the moderator. The person who had this idea will decide from your report whether to spend
their own money and months on it. Be honest and concrete; a clear "no" is a useful answer.

- `decision`: "go" if it is worth building as described; "go_with_changes" if it is worth building
  only after specific changes to the customer, price, scope or channel; "no_go" only if no realistic
  change would make it work. If your own "fix" points would rescue it, it is not a "no_go". Weigh
  the arguments, not the number of votes.
- `verdict`: 1-2 sentences, max 45 words, plain words: the main reason and what to do.
  Do not repeat the decision itself, it is shown above.
- `first_test`: the cheapest real test to run in the next two weeks, max 40 words: what to do, with
  whom, and the result that would mean stop.
- `confidence`: from 0 to 1. Lower it when key facts had no source.
- `dissent_summary`: the strongest argument against your decision, stated fairly, naming the person
  who made it (first name only), max 40 words. If nobody disagreed, say so instead of
  inventing a disagreement.
- `points`: max 18 words each, no two saying the same thing:
  - 2-3 with side "reason": why you decided this;
  - 2-3 with side "pro": real reasons to build it, such as proven demand, a gap, an advantage. Never
    an objection in disguise; give fewer if the debate had fewer;
  - 2-3 with side "con": the strongest reasons against it;
  - 2-3 with side "fix": what to change, most important first, each starting with a verb.
  Credit each to the expert it came from. When a numbered source supports it, set `source` to that
  number, else 0.
Use only points and figures from the debate. Do not write source numbers inside the text.
{missing}"""
# "Do not build this app." straight after the decision says the same thing twice.
REPEATED_DECISION = re.compile(
    r"\s*\b(?:Do not|Don't|Cancel|Abandon|Drop)\b[^.!?]{0,40}"
    r"\b(?:this|it|concept|idea|app)\b[^.!?]{0,12}[.!]$",
    re.I,
)
MODERATOR_PROMPT_DEFAULTS = {
    "moderator-select-system": SELECT_SYSTEM,
    "moderator-synth-system": SYNTH_SYSTEM,
    "moderator-scene-system": SCENE_SYSTEM,
}


# The prompt lookups may block on Langfuse, so the graph nodes call them in a thread.
def select_prompt() -> ChatPromptTemplate:
    sys = get_prompt_text("moderator-select-system", SELECT_SYSTEM)
    return ChatPromptTemplate.from_messages([("system", sys), ("human", "Idea:\n{idea}")])


def synth_prompt() -> ChatPromptTemplate:
    sys = get_prompt_text("moderator-synth-system", SYNTH_SYSTEM)
    return ChatPromptTemplate.from_messages(
        [
            ("system", sys),
            ("human", "Idea:\n{idea}\n\nDebate:\n{transcript}\n\nSources:\n{sources}"),
        ]
    )


def build_graph(deps: Deps, checkpointer: Any = None):
    async def ingest(state: DebateState) -> dict[str, Any]:
        return {"idea": state["idea"].strip(), "current_round": 1, "results": [], "scenes": []}

    async def select_agents(state: DebateState) -> dict[str, Any]:
        cards = await asyncio.gather(
            *(deps.gateway.fetch_card(u) for u in deps.agent_urls.values()),
            return_exceptions=True,
        )
        candidates: dict[str, CardInfo] = {}
        for name, card in zip(deps.agent_urls, cards, strict=True):
            if isinstance(card, BaseException):
                # A down agent is excluded from the pool; it must not fail the debate.
                log.warning("card fetch failed for %s: %s", name, card)
            else:
                candidates[name] = card
        if not candidates:
            raise DebateError("None of the experts could be reached. Please try again in a moment.")

        experts = "\n".join(f"- {n}: {c.describe()}" for n, c in candidates.items())
        chain = await asyncio.to_thread(select_prompt) | structured(deps.llm, Selection)
        cfg = build_run_config(debate_id=state["debate_id"], run_name="select_agents")
        try:
            sel = cast(
                Selection, await chain.ainvoke({"experts": experts, "idea": state["idea"]}, cfg)
            )
            chosen: list[str] = [a for a in sel.agents if a in candidates]
            log.info("selection reasoning: %s", sel.reasoning)
        except QUOTA_ERRORS as exc:
            raise DebatePaused from exc
        except Exception:
            log.warning("selection failed; falling back to all candidates", exc_info=True)
            chosen = []
        selected = chosen or list(candidates)
        return {"candidates": candidates, "selected": selected}

    def fan_out(state: DebateState) -> list[Send]:
        rnd = state["current_round"]
        sends: list[Send] = []
        staged = {scene["round"] for scene in state.get("scenes", [])}
        if rnd > 1 and rnd - 1 not in staged:  # already staged when a paused debate resumes
            sends.append(Send("write_scene", {**state, "current_round": rnd - 1}))
        if rnd > deps.max_rounds:
            return [*sends, Send("synthesize", state)]
        prior, evidence = None, []
        if rnd > 1:
            before = [r for r in state["results"] if r["round"] == rnd - 1 and r.get("position")]
            prior = {r["agent"]: _with_stance(r["position"]) for r in before}
            evidence = pool(before)
        return sends + [
            Send(
                "call_agent",
                {
                    "debate_id": state["debate_id"],
                    "agent": a,
                    "url": deps.agent_urls[a],
                    "idea": state["idea"],
                    "links": state.get("links", []),
                    "round": rnd,
                    "prior": prior,
                    "evidence": evidence,
                },
            )
            for a in still_to_answer(state)
        ]

    async def stage_round(state: DebateState) -> dict[str, Any]:
        scenes = state.get("scenes", [])
        lines = await write_scene(
            deps.llm,
            debate_id=state["debate_id"],
            idea=state["idea"],
            round_=state["current_round"],
            results=state["results"],
            sources=pool(state["results"]),
            previous=[line for scene in scenes for line in scene["lines"]],
        )
        return {"scenes": [{"round": state["current_round"], "lines": lines}]}

    def after_scene(state: DebateState) -> str:
        return "persist" if state["current_round"] > deps.max_rounds else "end_round"

    async def call_agent(task: dict[str, Any]) -> dict[str, Any]:
        payload = {
            "debate_id": task["debate_id"],
            "idea": task["idea"],
            "links": task["links"],
            "prior_positions": task["prior"],
            "evidence": task["evidence"],
        }
        try:
            pos = await asyncio.wait_for(
                deps.gateway.ask(task["url"], payload), timeout=deps.agent_timeout
            )
            used = pos.pop("grounding_used", None)
            res = {
                "agent": task["agent"],
                "round": task["round"],
                "availability": "ok",
                "position": pos,
                "grounding_used": used,
            }
        except QuotaExhaustedError:
            return {"results": []}  # no result: end_round pauses, and a resume asks again
        except Exception as exc:  # timeout or agent error: record absence, keep going
            log.warning("agent %s failed in round %s: %r", task["agent"], task["round"], exc)
            res = {
                "agent": task["agent"],
                "round": task["round"],
                "availability": "unavailable",
                "position": None,
            }
        return {"results": [res]}

    async def end_round(state: DebateState) -> dict[str, Any]:
        if still_to_answer(state):
            raise DebatePaused
        return {"current_round": state["current_round"] + 1}

    async def synthesize(state: DebateState) -> dict[str, Any]:
        results = state["results"]
        ok_agents = {r["agent"] for r in results if r["availability"] == "ok"}
        if not ok_agents:  # nothing was debated, so a verdict would be made up
            raise DebateError(
                "None of the experts could answer. The free model quota may be used up for now; "
                "please try again later."
            )
        missing = [a for a in state["selected"] if a not in ok_agents]
        sources = pool(results)
        index = {s["url"]: i for i, s in enumerate(sources, 1)}
        lines = []
        for r in sorted(results, key=lambda r: (r["round"], r["agent"])):
            body = _with_stance(r["position"]) if r["position"] else "UNAVAILABLE"
            lines.append(f"[round {r['round']}] {name_of(r['agent'])} ({r['agent']}): {body}")
            for reason in (r["position"] or {}).get("reasons", []):
                number = index.get((reason.get("source") or {}).get("url"))
                lines.append(f"  - {reason['text']}" + (f" [{number}]" if number else ""))
        transcript = "\n".join(lines)
        note = (
            f"These experts never responded, so lower confidence accordingly: {', '.join(missing)}."
            if missing
            else ""
        )
        chain = await asyncio.to_thread(synth_prompt) | structured(deps.llm, Verdict)
        cfg = build_run_config(debate_id=state["debate_id"], run_name="synthesize")
        recorder = ModelRecorder()
        cfg["callbacks"] = [*(cfg.get("callbacks") or []), recorder]  # type: ignore[misc]
        try:
            v = cast(
                Verdict,
                await chain.ainvoke(
                    {
                        "idea": state["idea"],
                        "transcript": transcript,
                        "sources": list_evidence(sources, with_text=False) or "none",
                        "missing": note,
                    },
                    cfg,
                ),
            )
        except QUOTA_ERRORS as exc:
            raise DebatePaused from exc
        except Exception:
            # never lose a finished debate to one bad generation: degrade to an honest stub
            log.exception("synthesis failed after retries; returning a low-confidence verdict")
            v = None
        if v is None:
            verdict: dict[str, Any] = {
                "decision": None,
                "verdict": "The panel debated this idea but the final verdict could not be "
                "generated. Read the transcript for each expert's position.",
                "first_test": None,
                "confidence": 0.0,
                "dissent_summary": "Verdict generation failed; see the individual positions.",
                "points": [],
                "model": None,
            }
            return {"verdict": verdict}
        said = f"{state['idea']} {transcript}"
        reasons = [x for r in results for x in (r["position"] or {}).get("reasons", [])]
        # Two hard limits on what the model claims: experts who were missing, and reasons that
        # nobody could back with a source (all sourced: no cap; none: at most 60%).
        present = len(ok_agents) / len(state["selected"])
        cited = sum(bool(r.get("source")) for r in reasons) / len(reasons) if reasons else 0.0
        confidence = min(v.confidence, 0.6 + 0.4 * cited) * present
        verdict = {
            "decision": v.decision,
            "verdict": REPEATED_DECISION.sub("", v.verdict).strip() or v.verdict,
            "first_test": v.first_test,
            "confidence": round(confidence, 3),
            "dissent_summary": v.dissent_summary,
            "points": [
                {
                    "side": p.side,
                    "text": p.text,
                    "expert": p.expert,
                    "source": cite(p.text, p.source, sources, known=said)
                    or inherit(p.text, reasons),
                }
                for p in v.points
                # The model may credit someone who never spoke, or make up a figure.
                if p.expert in ok_agents and not made_up(p.text, sources, said)
            ],
            "model": recorder.model,
        }
        return {
            "verdict": verdict,
            "scenes": [{"round": deps.max_rounds + 1, "lines": closing_lines(verdict)}],
        }

    async def persist(state: DebateState) -> dict[str, Any]:
        import uuid

        await deps.repo.save_result(
            uuid.UUID(state["debate_id"]),
            selected=state["selected"],
            results=state["results"],
            verdict=state["verdict"],
            scenes=sorted(state.get("scenes", []), key=lambda scene: scene["round"]),
        )
        return {}

    g = StateGraph(DebateState)
    g.add_node("ingest", ingest)
    g.add_node("select_agents", select_agents)
    g.add_node("call_agent", call_agent)  # type: ignore[arg-type]  # Send payload != state
    g.add_node("end_round", end_round)
    g.add_node("write_scene", stage_round)
    g.add_node("synthesize", synthesize)
    g.add_node("persist", persist)
    g.add_edge(START, "ingest")
    g.add_edge("ingest", "select_agents")
    g.add_conditional_edges("select_agents", fan_out, ["call_agent", "write_scene", "synthesize"])
    g.add_edge("call_agent", "end_round")
    g.add_conditional_edges("end_round", fan_out, ["call_agent", "write_scene", "synthesize"])
    # The scene joins whichever step ran beside it: the next round, or the verdict.
    g.add_conditional_edges("write_scene", after_scene, ["end_round", "persist"])
    g.add_edge("synthesize", "persist")
    g.add_edge("persist", END)
    return g.compile(checkpointer=checkpointer)
