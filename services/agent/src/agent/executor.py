import asyncio
import json
import logging
from collections.abc import Callable
from typing import Any

from a2a.helpers import get_message_text, new_data_message
from a2a.server.agent_execution import AgentExecutor, RequestContext
from a2a.server.events import EventQueue
from langchain_core.runnables import Runnable

from agent.grounding import Grounder
from agent.roles import Role
from experts_shared.llm import QUOTA_ERRORS, ModelRecorder
from experts_shared.prompts import format_context
from experts_shared.settings import get_settings
from experts_shared.tracing import build_run_config

log = logging.getLogger(__name__)

ChainFactory = Callable[[bool], Runnable]


class ExpertExecutor(AgentExecutor):
    """Request payload (JSON text): {debate_id, idea, prior_positions?}. Replies with one data
    Message holding the Position. prior_positions present => rebuttal round."""

    def __init__(
        self, role: Role, chain_factory: ChainFactory, grounder: Grounder | None = None
    ) -> None:
        self.role = role
        self.chain_factory = chain_factory
        self.grounder = grounder

    async def execute(self, context: RequestContext, event_queue: EventQueue) -> None:
        if context.message is None:
            raise ValueError("request has no message")
        payload = json.loads(get_message_text(context.message))
        prior = payload.get("prior_positions") or None
        chain = self.chain_factory(prior is not None)
        config = build_run_config(
            debate_id=payload.get("debate_id", "unknown"),
            run_name=f"{self.role.id}-{'rebuttal' if prior else 'position'}",
            tags=[self.role.id],
        )
        notes = ""
        used: list[dict[str, Any]] = []
        if self.grounder and prior is None:  # research once, in round 1 only (token budget)
            try:
                notes, used = await asyncio.wait_for(
                    self.grounder.gather(
                        role=self.role.display_name,
                        idea=payload["idea"],
                        links=payload.get("links") or [],
                        debate_id=payload.get("debate_id", "unknown"),
                    ),
                    timeout=get_settings().grounding_budget_seconds,
                )
            except TimeoutError:
                log.warning("research budget exceeded; answering without notes")
        prompt_ctx = format_context(prior, me=self.role.id)
        if notes:
            prompt_ctx = f"Research notes (from tools):\n{notes}\n\n{prompt_ctx}"
        recorder = ModelRecorder()
        config["callbacks"] = [*(config.get("callbacks") or []), recorder]  # type: ignore[misc]
        try:
            position = await chain.ainvoke(
                {
                    "role": self.role.display_name,
                    "focus": self.role.focus,
                    "idea": payload["idea"],
                    "context": prompt_ctx,
                },
                config=config,
            )
            data = {
                "agent": self.role.id,
                **position.model_dump(),
                "model": recorder.model,
                "grounding_used": used,
            }
        except QUOTA_ERRORS:
            # Not a failure of this expert: the moderator pauses the debate and asks again later.
            log.warning("every model is out of quota")
            data = {"agent": self.role.id, "error": "quota"}
        await event_queue.enqueue_event(
            new_data_message(data, context_id=context.context_id, task_id=context.task_id)
        )

    async def cancel(self, context: RequestContext, event_queue: EventQueue) -> None:
        raise NotImplementedError("cancel is not supported")
