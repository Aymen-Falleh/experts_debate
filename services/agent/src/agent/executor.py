import asyncio
import json
import logging
import re
from collections.abc import Callable
from typing import Any

from a2a.helpers import get_message_text, new_data_message
from a2a.server.agent_execution import AgentExecutor, RequestContext
from a2a.server.events import EventQueue
from langchain_core.runnables import Runnable

from agent.grounding import Grounder
from agent.roles import Role
from experts_shared.evidence import Source, cite, made_up, without_made_up
from experts_shared.llm import QUOTA_ERRORS, ModelRecorder
from experts_shared.prompts import format_context
from experts_shared.schemas import Position
from experts_shared.settings import get_settings
from experts_shared.tracing import build_run_config

log = logging.getLogger(__name__)

ChainFactory = Callable[[bool], Runnable]

# "(source 2)", "(about $25, source 5)" or "[3]": the page shows the link instead.
SOURCE_NUMBER = re.compile(
    r"\s*\((?:sources?|evidence)\s+[\d,\sand]+\)|,\s*(?:sources?|evidence)\s+\d+(?=\))|\s*\[\d+\]",
    re.I,
)
UNSUPPORTED = (
    "Your last draft used figures that are in no source: {figures}. Write it again without them, "
    'or say openly that it is "my estimate".\n\n'
)


def _all_text(p: Position) -> str:
    return " ".join([p.summary, *(r.text for r in p.reasons)])


def drop_made_up(p: Position, evidence: list[Source], known: str) -> Position:
    """Last resort after the second try: cut what is still unsupported, but never everything."""
    reasons = [r for r in p.reasons if not made_up(r.text, evidence, known)]
    summary = without_made_up(p.summary, evidence, known)
    return p.model_copy(
        update={"reasons": reasons or p.reasons[:1], "summary": summary or p.summary}
    )


class ExpertExecutor(AgentExecutor):
    """Request payload (JSON text): {debate_id, idea, links?, prior_positions?, evidence?}. Replies
    with one data Message holding the Position. prior_positions present => rebuttal round."""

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
        used: list[dict[str, Any]] = []
        evidence: list[Source] = payload.get("evidence") or []  # round 2: everyone's sources
        if self.grounder and prior is None:  # research once, in round 1 only (token budget)
            try:
                used = await asyncio.wait_for(
                    self.grounder.gather(
                        role=self.role,
                        idea=payload["idea"],
                        links=payload.get("links") or [],
                        debate_id=payload.get("debate_id", "unknown"),
                    ),
                    timeout=get_settings().grounding_budget_seconds,
                )
            except TimeoutError:
                log.warning("research budget exceeded; answering without sources")
            evidence = [s for u in used for s in u.get("sources", [])]
        prompt_ctx = format_context(prior, me=self.role.id, evidence=evidence)
        recorder = ModelRecorder()
        config["callbacks"] = [*(config.get("callbacks") or []), recorder]  # type: ignore[misc]
        idea = payload["idea"]
        known = f"{idea} {json.dumps(prior)}" if prior else idea
        ask = {
            "role": self.role.display_name,
            "focus": self.role.focus,
            "idea": idea,
            "context": prompt_ctx,
        }
        try:
            position = await chain.ainvoke(ask, config=config)
            if invented := made_up(_all_text(position), evidence, known):
                # Statistics are what people act on, so ask again rather than pass on a guess.
                log.info("asking again: no source for %s", sorted(invented))
                ask["context"] += UNSUPPORTED.format(figures=", ".join(sorted(invented)))
                position = await chain.ainvoke(ask, config=config)
            position = drop_made_up(position, evidence, known)
            data = {
                "agent": self.role.id,
                **position.model_dump(),
                "summary": SOURCE_NUMBER.sub("", position.summary),
                "reasons": [
                    {"text": r.text, "source": cite(r.text, r.source, evidence, known)}
                    for r in position.reasons
                ],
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
