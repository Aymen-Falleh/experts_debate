"""Runs a debate end to end, maintains its status and publishes progress events. Kept behind a
tiny interface so a queue (Celery) can replace in-process execution later."""

import logging
import uuid
from typing import Any

from app.events import EventBus
from app.graph import Deps, build_graph
from app.scoring import compute_scores, publish_scores
from experts_shared.tracing import build_run_config

log = logging.getLogger(__name__)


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
            # input=None tells LangGraph to continue from the last checkpoint of this thread
            initial = None if resume else {"debate_id": did, "idea": idea, "links": links}
            async for chunk in self.graph.astream(initial, cfg, stream_mode="updates"):
                for node, update in chunk.items():
                    self.bus.publish(did, _describe(node, update))
                    if node == "call_agent":
                        results.extend((update or {}).get("results", []))
                    elif node == "synthesize":
                        verdict = (update or {}).get("verdict")
            publish_scores(did, compute_scores(results, verdict))
        except Exception as exc:
            log.exception("debate failed", extra={"debate_id": did})
            status, error = "failed", repr(exc)[:500]
            await repo.set_status(debate_id, "failed", error=error)
        self.bus.publish(did, {"type": "done", "status": status, "error": error})
