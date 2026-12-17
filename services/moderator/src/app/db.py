"""Persistence. Portable column types (JSON, Uuid) so tests run on SQLite and prod on Postgres."""

import uuid
from datetime import UTC, datetime

from sqlalchemy import JSON, DateTime, Float, ForeignKey, Integer, String, Text, Uuid
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


def _now() -> datetime:
    return datetime.now(UTC)


class Base(DeclarativeBase):
    pass


class Debate(Base):
    __tablename__ = "debates"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    idea_text: Mapped[str] = mapped_column(Text)
    idea_links: Mapped[list] = mapped_column(JSON, default=list)
    idea_images: Mapped[list] = mapped_column(JSON, default=list)
    selected_agents: Mapped[list] = mapped_column(JSON, default=list)
    status: Mapped[str] = mapped_column(
        String(16), default="queued"
    )  # queued|running|paused|completed|failed
    verdict: Mapped[str | None] = mapped_column(Text, nullable=True)
    decision: Mapped[str | None] = mapped_column(String(16), nullable=True)  # see Verdict
    first_test: Mapped[str | None] = mapped_column(Text, nullable=True)
    scenes: Mapped[list | None] = mapped_column(JSON, nullable=True)  # [{"round", "lines"}]
    verdict_confidence: Mapped[float | None] = mapped_column(Float, nullable=True)
    dissent_summary: Mapped[str | None] = mapped_column(Text, nullable=True)
    verdict_points: Mapped[list | None] = mapped_column(JSON, nullable=True)
    verdict_model: Mapped[str | None] = mapped_column(String(64), nullable=True)
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    rounds: Mapped[list["DebateRound"]] = relationship(
        back_populates="debate", order_by="DebateRound.round_number", cascade="all, delete-orphan"
    )


class DebateRound(Base):
    __tablename__ = "debate_rounds"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    debate_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("debates.id", ondelete="CASCADE"))
    round_number: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    debate: Mapped[Debate] = relationship(back_populates="rounds")
    messages: Mapped[list["AgentMessage"]] = relationship(
        back_populates="round", cascade="all, delete-orphan"
    )


class AgentMessage(Base):
    __tablename__ = "agent_messages"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    round_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("debate_rounds.id", ondelete="CASCADE"))
    agent_name: Mapped[str] = mapped_column(String(32))
    content: Mapped[str] = mapped_column(Text)  # position summary; empty if unavailable
    position: Mapped[dict | None] = mapped_column(JSON, nullable=True)  # full structured Position
    availability: Mapped[str] = mapped_column(String(16), default="ok")  # ok|unavailable
    grounding_used: Mapped[list | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    round: Mapped[DebateRound] = relationship(back_populates="messages")


def make_session_factory(url: str) -> async_sessionmaker[AsyncSession]:
    return async_sessionmaker(create_async_engine(url), expire_on_commit=False)
