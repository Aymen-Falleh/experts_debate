import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import func, select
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

    async def save_result(
        self,
        debate_id: uuid.UUID,
        *,
        selected: list[str],
        results: list[dict[str, Any]],
        verdict: dict[str, Any],
    ) -> None:
        """Persist everything in one transaction so a debate is never half-written."""
        async with self.sessions() as s, s.begin():
            d = await _require(s, debate_id)
            d.selected_agents = selected
            d.verdict = verdict["verdict"]
            d.verdict_confidence = verdict["confidence"]
            d.dissent_summary = verdict["dissent_summary"]
            d.status = "completed"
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
