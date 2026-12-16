"""Runs a debate end to end, maintains its status and publishes progress events. Kept behind a
tiny interface so a queue (Celery) can replace in-process execution later."""

import asyncio
import logging
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from app.db import Debate
from app.events import EventBus
from app.graph import DebateError, Deps, build_graph
from app.scoring import compute_scores, publish_scores
from experts_shared.tracing import build_run_config

log = logging.getLogger(__name__)

GENERIC_ERROR = "Something went wrong while running this debate. Please try again."

RECOVERY_MAX_AGE = timedelta(hours=1)  # older debates are failed, so a bad one cannot retry forever


def _describe(node: str, update: dict[str, Any] | None) -> dict[str, Any]:
    """Compact, UI-friendly event for one finished graph node."""
    ev: dict[str, Any] = {"type": "node", "node": node}
    update = update or {}
    if node == "select_agents":
        ev["selected"] = update.get("selected", [])
    elif node == "call_agent":
        r = (update.get("results") or [{}])[0]
        pos = r.get("position")
        ev.update(
            agent=r.get("agent"),
            round=r.get("round"),
            availability=r.get("availability"),
            summary=pos["summary"] if pos else None,
            position=pos,
            grounding_used=r.get("grounding_used"),
        )
    elif node == "synthesize":
        ev["verdict"] = update.get("verdict")
    return ev


class DebateRunner:
    def __init__(self, deps: Deps, checkpointer: Any = None, bus: EventBus | None = None) -> None:
        self.deps = deps
        self.bus = bus or EventBus()
        self.set_checkpointer(checkpointer)

    def set_checkpointer(self, checkpointer: Any) -> None:
        """The Postgres saver only exists inside the app lifespan; rebuild the graph with it."""
        self.graph = build_graph(self.deps, checkpointer)

    async def run(
        self, debate_id: uuid.UUID, idea: str, links: list[str], *, resume: bool = False
    ) -> None:
        repo, did = self.deps.repo, str(debate_id)
        await repo.set_status(debate_id, "running")
        self.bus.publish(did, {"type": "status", "status": "running"})
        cfg = build_run_config(debate_id=did, run_name="debate")
        cfg["configurable"] = {"thread_id": did}  # checkpoint key
        status, error = "completed", None
        results: list[dict[str, Any]] = []
        verdict: dict[str, Any] | None = None
        try:
            if resume:
                # The event bus died with the old process: replay what is already done, so the
                # live view and the scores cover the whole debate.
                saved = (await self.graph.aget_state(cfg)).values
                if saved.get("selected"):
                    self.bus.publish(
                        did, _describe("select_agents", {"selected": saved["selected"]})
                    )
                for r in saved.get("results", []):
                    results.append(r)
                    self.bus.publish(did, _describe("call_agent", {"results": [r]}))
                verdict = saved.get("verdict")
                if verdict:
                    self.bus.publish(did, _describe("synthesize", {"verdict": verdict}))
            # input=None tells LangGraph to continue from the last checkpoint of this thread
            initial = None if resume else {"debate_id": did, "idea": idea, "links": links}
            async for chunk in self.graph.astream(initial, cfg, stream_mode="updates"):
                for node, update in chunk.items():
                    self.bus.publish(did, _describe(node, update))
                    if node == "call_agent":
                        results.extend((update or {}).get("results", []))
                    elif node == "synthesize":
                        verdict = (update or {}).get("verdict")
        except Exception as exc:
            log.exception("debate failed", extra={"debate_id": did})
            # details stay in the log; `error` is shown to the user
            status, error = "failed", str(exc) if isinstance(exc, DebateError) else GENERIC_ERROR
            await repo.set_status(debate_id, "failed", error=error)
        self.bus.publish(did, {"type": "done", "status": status, "error": error})
        if status == "completed":
            # After `done` and in a thread: the Langfuse flush blocks until it times out when
            # Langfuse is down, and must not delay the user or freeze the server.
            await asyncio.to_thread(publish_scores, did, compute_scores(results, verdict))

    async def recover(self, debates: list[Debate]) -> None:
        """Finish debates interrupted by a restart, one at a time to spare the LLM quota."""
        for d in debates:
            try:
                await self._recover_one(d)
            except Exception:  # one broken debate must not block the others
                log.exception("could not recover debate", extra={"debate_id": str(d.id)})

    async def _recover_one(self, d: Debate) -> None:
        created = d.created_at if d.created_at.tzinfo else d.created_at.replace(tzinfo=UTC)
        if datetime.now(UTC) - created > RECOVERY_MAX_AGE:
            error = "The server restarted during this debate and it is too old to resume."
            await self.deps.repo.set_status(d.id, "failed", error=error)
            self.bus.publish(str(d.id), {"type": "done", "status": "failed", "error": error})
            return
        state = await self.graph.aget_state({"configurable": {"thread_id": str(d.id)}})
        resume = bool(state.values)  # no checkpoint yet: start from the beginning
        log.info("recovering debate %s (%s)", d.id, "resume" if resume else "from the start")
        await self.run(d.id, d.idea_text, d.idea_links, resume=resume)
