"""Moderator LangGraph.

ingest -> select_agents -> [Send x N] call_agent -> end_round -> (more rounds? Send again)
       -> synthesize -> persist
"""

import asyncio
import logging
import operator
from dataclasses import dataclass
from typing import Annotated, Any, TypedDict, cast

from langchain_core.language_models import BaseChatModel
from langchain_core.prompts import ChatPromptTemplate
from langgraph.graph import END, START, StateGraph
from langgraph.types import Send

from app.a2a_client import AgentGateway, CardInfo, QuotaExhaustedError
from app.repo import DebateRepo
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
    "You moderate an expert panel. Choose the 2-5 experts whose skills are relevant to "
    "the idea. Only choose from the listed experts.\n\nExperts:\n{experts}"
)
SYNTH_SYSTEM = (
    "You are the moderator. Given the experts' positions across all rounds, produce a "
    "final recommendation (max 120 words), a confidence in [0,1], and a short summary of "
    "the main dissent. Weigh the arguments, not the number of votes. For the dissent, state the "
    "strongest argument against your recommendation fairly and name the expert who made it; if "
    "nobody disagreed, say so instead of inventing a disagreement. In `points`, list the 2-3 "
    "strongest reasons for the idea (pro) and the 2-3 strongest against it (con), max 18 words "
    "each, credited to the expert who made the point. Use only points made in the debate. {missing}"
)
MODERATOR_PROMPT_DEFAULTS = {
    "moderator-select-system": SELECT_SYSTEM,
    "moderator-synth-system": SYNTH_SYSTEM,
}


# The prompt lookups may block on Langfuse, so the graph nodes call them in a thread.
def select_prompt() -> ChatPromptTemplate:
    sys = get_prompt_text("moderator-select-system", SELECT_SYSTEM)
    return ChatPromptTemplate.from_messages([("system", sys), ("human", "Idea:\n{idea}")])


def synth_prompt() -> ChatPromptTemplate:
    sys = get_prompt_text("moderator-synth-system", SYNTH_SYSTEM)
    return ChatPromptTemplate.from_messages(
        [("system", sys), ("human", "Idea:\n{idea}\n\nDebate:\n{transcript}")]
    )


def build_graph(deps: Deps, checkpointer: Any = None):
    async def ingest(state: DebateState) -> dict[str, Any]:
        return {"idea": state["idea"].strip(), "current_round": 1, "results": []}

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

    def fan_out(state: DebateState) -> list[Send] | str:
        rnd = state["current_round"]
        if rnd > deps.max_rounds:
            return "synthesize"
        prior = None
        if rnd > 1:
            prior = {
                r["agent"]: _with_stance(r["position"])
                for r in state["results"]
                if r["round"] == rnd - 1 and r.get("position")
            }
        return [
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
                },
            )
            for a in still_to_answer(state)
        ]

    async def call_agent(task: dict[str, Any]) -> dict[str, Any]:
        payload = {
            "debate_id": task["debate_id"],
            "idea": task["idea"],
            "links": task["links"],
            "prior_positions": task["prior"],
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
        lines = []
        for r in sorted(results, key=lambda r: (r["round"], r["agent"])):
            body = _with_stance(r["position"]) if r["position"] else "UNAVAILABLE"
            lines.append(f"[round {r['round']}] {r['agent']}: {body}")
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
                    {"idea": state["idea"], "transcript": "\n".join(lines), "missing": note}, cfg
                ),
            )
        except QUOTA_ERRORS as exc:
            raise DebatePaused from exc
        except Exception:
            # never lose a finished debate to one bad generation: degrade to an honest stub
            log.exception("synthesis failed after retries; returning a low-confidence verdict")
            v = Verdict(
                verdict="The panel debated this idea but the final verdict could not be generated. "
                "Read the transcript above for each expert's position.",
                confidence=0.0,
                dissent_summary="Verdict generation failed; see the individual positions.",
                points=[],
            )
        confidence = v.confidence * (len(ok_agents) / len(state["selected"]))  # hard cap
        return {
            "verdict": {
                "verdict": v.verdict,
                "confidence": round(confidence, 3),
                "dissent_summary": v.dissent_summary,
                # The model may credit someone who never spoke; drop such points.
                "points": [p.model_dump() for p in v.points if p.expert in ok_agents],
                "model": recorder.model,
            }
        }

    async def persist(state: DebateState) -> dict[str, Any]:
        import uuid

        await deps.repo.save_result(
            uuid.UUID(state["debate_id"]),
            selected=state["selected"],
            results=state["results"],
            verdict=state["verdict"],
        )
        return {}

    g = StateGraph(DebateState)
    g.add_node("ingest", ingest)
    g.add_node("select_agents", select_agents)
    g.add_node("call_agent", call_agent)  # type: ignore[arg-type]  # Send payload != state
    g.add_node("end_round", end_round)
    g.add_node("synthesize", synthesize)
    g.add_node("persist", persist)
    g.add_edge(START, "ingest")
    g.add_edge("ingest", "select_agents")
    g.add_conditional_edges("select_agents", fan_out, ["call_agent", "synthesize"])
    g.add_edge("call_agent", "end_round")
    g.add_conditional_edges("end_round", fan_out, ["call_agent", "synthesize"])
    g.add_edge("synthesize", "persist")
    g.add_edge("persist", END)
    return g.compile(checkpointer=checkpointer)
