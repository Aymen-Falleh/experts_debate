"""Runs a debate end to end and maintains its status. Kept behind a tiny interface so a
queue (Celery) can replace in-process execution later."""

import logging
import uuid
from typing import Any

from app.graph import Deps, build_graph
from experts_shared.tracing import build_run_config

log = logging.getLogger(__name__)


class DebateRunner:
    def __init__(self, deps: Deps, checkpointer: Any = None) -> None:
        self.deps = deps
        self.graph = build_graph(deps, checkpointer)

    async def run(
        self, debate_id: uuid.UUID, idea: str, links: list[str], *, resume: bool = False
    ) -> None:
        repo = self.deps.repo
        await repo.set_status(debate_id, "running")
        cfg = build_run_config(debate_id=str(debate_id), run_name="debate")
        cfg["configurable"] = {"thread_id": str(debate_id)}  # checkpoint key
        try:
            # input=None tells LangGraph to continue from the last checkpoint of this thread
            initial = (
                None if resume else {"debate_id": str(debate_id), "idea": idea, "links": links}
            )
            await self.graph.ainvoke(initial, cfg)
        except Exception as exc:
            log.exception("debate %s failed", debate_id)
            await repo.set_status(debate_id, "failed", error=repr(exc)[:500])
