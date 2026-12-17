import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlalchemy.orm import selectinload

from app.db import AgentMessage, Debate, DebateRound


async def _require(s: AsyncSession, debate_id: uuid.UUID) -> Debate:
    d = await s.get(Debate, debate_id)
    if d is None:
        raise LookupError(f"debate {debate_id} not found")
    return d


class DebateRepo:
    def __init__(self, sessions: async_sessionmaker[AsyncSession]) -> None:
        self.sessions = sessions

    async def create(
        self, idea_text: str, links: list[str], images: list[str] | None = None
    ) -> uuid.UUID:
        async with self.sessions() as s, s.begin():
            d = Debate(idea_text=idea_text, idea_links=links, idea_images=images or [])
            s.add(d)
        return d.id

    async def set_status(self, debate_id: uuid.UUID, status: str, error: str | None = None) -> None:
        async with self.sessions() as s, s.begin():
            d = await _require(s, debate_id)
            d.status = status
            d.error = error

    async def save_scenes(self, debate_id: uuid.UUID, scenes: list[dict[str, Any]]) -> None:
        """Saved as soon as they exist: a line can only be heard once it can be looked up."""
        async with self.sessions() as s, s.begin():
            (await _require(s, debate_id)).scenes = list(scenes)

    async def save_result(
        self,
        debate_id: uuid.UUID,
        *,
        selected: list[str],
        results: list[dict[str, Any]],
        verdict: dict[str, Any],
        scenes: list[dict[str, Any]],
    ) -> None:
        """Persist everything in one transaction so a debate is never half-written."""
        async with self.sessions() as s, s.begin():
            d = await _require(s, debate_id)
            d.selected_agents = selected
            d.verdict = verdict["verdict"]
            d.decision = verdict.get("decision")
            d.first_test = verdict.get("first_test")
            d.scenes = scenes
            d.verdict_confidence = verdict["confidence"]
            d.dissent_summary = verdict["dissent_summary"]
            d.verdict_points = verdict.get("points")
            d.verdict_model = verdict.get("model")
            d.status = "completed"
            await self._write_rounds(s, debate_id, results)

    async def save_progress(
        self,
        debate_id: uuid.UUID,
        *,
        selected: list[str],
        results: list[dict[str, Any]],
        scenes: list[dict[str, Any]],
    ) -> None:
        """What an unfinished debate has so far, so its page is not empty."""
        async with self.sessions() as s, s.begin():
            d = await _require(s, debate_id)
            d.selected_agents = selected
            d.scenes = scenes
            await self._write_rounds(s, debate_id, results)

    @staticmethod
    async def _write_rounds(
        s: AsyncSession, debate_id: uuid.UUID, results: list[dict[str, Any]]
    ) -> None:
        # Replace earlier partial rounds: a resumed debate saves its full transcript again.
        old = select(DebateRound.id).where(DebateRound.debate_id == debate_id)
        await s.execute(delete(AgentMessage).where(AgentMessage.round_id.in_(old)))
        await s.execute(delete(DebateRound).where(DebateRound.debate_id == debate_id))
        for n in sorted({r["round"] for r in results}):
            rnd = DebateRound(debate_id=debate_id, round_number=n)
            s.add(rnd)
            for r in (x for x in results if x["round"] == n):
                pos = r.get("position")
                rnd.messages.append(
                    AgentMessage(
                        agent_name=r["agent"],
                        content=pos["summary"] if pos else "",
                        position=pos,
                        availability=r["availability"],
                        grounding_used=r.get("grounding_used"),
                    )
                )

    async def claim_paused(self, debate_id: uuid.UUID) -> bool:
        """Atomically take a paused debate, so a double click cannot run it twice."""
        async with self.sessions() as s, s.begin():
            q = (
                update(Debate)
                .where(Debate.id == debate_id, Debate.status == "paused")
                .values(status="running", error=None)
                .returning(Debate.id)
            )
            return (await s.execute(q)).scalar_one_or_none() is not None

    async def get(self, debate_id: uuid.UUID) -> Debate | None:
        async with self.sessions() as s:
            q = (
                select(Debate)
                .where(Debate.id == debate_id)
                .options(selectinload(Debate.rounds).selectinload(DebateRound.messages))
            )
            return (await s.execute(q)).scalar_one_or_none()

    async def list_unfinished(self) -> list[Debate]:
        """Debates a previous process left behind, oldest first."""
        async with self.sessions() as s:
            q = (
                select(Debate)
                .where(Debate.status.in_(("queued", "running")))
                .order_by(Debate.created_at)
            )
            return list((await s.execute(q)).scalars())

    async def count_since(self, since: datetime) -> int:
        async with self.sessions() as s:
            q = select(func.count()).select_from(Debate).where(Debate.created_at >= since)
            return (await s.execute(q)).scalar_one()
