import json
import logging
from collections.abc import Callable

from a2a.helpers import get_message_text, new_data_message
from a2a.server.agent_execution import AgentExecutor, RequestContext
from a2a.server.events import EventQueue
from langchain_core.runnables import Runnable

from agent.roles import Role
from experts_shared.prompts import format_context
from experts_shared.tracing import build_run_config

log = logging.getLogger(__name__)

ChainFactory = Callable[[bool], Runnable]


class ExpertExecutor(AgentExecutor):
    """Request payload (JSON text): {debate_id, idea, prior_positions?}. Replies with one data
    Message holding the Position. prior_positions present => rebuttal round."""

    def __init__(self, role: Role, chain_factory: ChainFactory) -> None:
        self.role = role
        self.chain_factory = chain_factory

    async def execute(self, context: RequestContext, event_queue: EventQueue) -> None:
        payload = json.loads(get_message_text(context.message))
        prior = payload.get("prior_positions") or None
        chain = self.chain_factory(prior is not None)
        config = build_run_config(
            debate_id=payload.get("debate_id", "unknown"),
            run_name=f"{self.role.id}-{'rebuttal' if prior else 'position'}",
            tags=[self.role.id],
        )
        position = await chain.ainvoke(
            {
                "role": self.role.display_name,
                "focus": self.role.focus,
                "idea": payload["idea"],
                "context": format_context(prior),
            },
            config=config,
        )
        data = {"agent": self.role.id, **position.model_dump()}
        await event_queue.enqueue_event(
            new_data_message(data, context_id=context.context_id, task_id=context.task_id)
        )

    async def cancel(self, context: RequestContext, event_queue: EventQueue) -> None:
        raise NotImplementedError("cancel is not supported")
