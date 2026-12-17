"""REST + SSE API.

POST /api/debates          -> 202 {id, status}; the debate runs in the background
GET  /api/debates/{id}     -> full state (public: shareable link)
GET  /api/debates?ids=a,b  -> states for a client-held list of ids (no accounts in the MVP)
POST /api/debates/{id}/resume -> 202; continues a debate that ran out of model quota
GET  /api/debates/{id}/speech/{round}/{index} -> voice and mouth shapes of one scene line
GET  /api/debates/{id}/stream -> SSE progress; replays history, then live, ends with `done`
"""

import asyncio
import json
import logging
import uuid
from collections.abc import Coroutine
from datetime import UTC, datetime
from typing import Any

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field, field_validator
from slowapi import Limiter
from slowapi.errors import RateLimitExceeded
from slowapi.util import get_remote_address

from app.db import Debate
from app.events import EventBus
from app.repo import DebateRepo
from app.runner import DebateRunner

log = logging.getLogger(__name__)

MAX_IMAGE_CHARS = 700_000  # ~500KB of binary once base64-encoded
STREAM_GRACE_SECONDS = 300
RESUME_LIMIT = "20/hour"  # cheaper than a new debate, but each try still costs a few requests


class CreateDebate(BaseModel):
    idea_text: str = Field(min_length=10, max_length=4000)
    links: list[str] = Field(default_factory=list, max_length=3)
    images: list[str] = Field(default_factory=list, max_length=2)

    @field_validator("links")
    @classmethod
    def _http_only(cls, v: list[str]) -> list[str]:
        for u in v:
            if not u.startswith(("http://", "https://")) or len(u) > 2000:
                raise ValueError("links must be http(s) URLs")
        return v

    @field_validator("images")
    @classmethod
    def _small(cls, v: list[str]) -> list[str]:
        if any(len(i) > MAX_IMAGE_CHARS for i in v):
            raise ValueError("image too large (max ~500KB)")
        return v


def serialize(d: Debate) -> dict[str, Any]:
    return {
        "id": str(d.id),
        "created_at": d.created_at.isoformat(),
        "idea_text": d.idea_text,
        "idea_links": d.idea_links,
        "status": d.status,
        "selected_agents": d.selected_agents,
        "verdict": d.verdict,
        "decision": d.decision,
        "first_test": d.first_test,
        "scenes": d.scenes or [],
        "verdict_confidence": d.verdict_confidence,
        "dissent_summary": d.dissent_summary,
        "verdict_points": d.verdict_points,
        "verdict_model": d.verdict_model,
        "error": d.error,
        "rounds": [
            {
                "round": r.round_number,
                "messages": [
                    {
                        "agent": m.agent_name,
                        "availability": m.availability,
                        "content": m.content,
                        "position": m.position,
                        "grounding_used": m.grounding_used,
                    }
                    for m in sorted(r.messages, key=lambda m: m.created_at)
                ],
            }
            for r in d.rounds
        ],
    }


def create_api(
    repo: DebateRepo,
    runner: DebateRunner,
    *,
    bus: EventBus,
    rate_limit: str = "5/hour",
    daily_cap: int = 50,
    lifespan=None,
    cors_origins: list[str] | None = None,
) -> FastAPI:
    app = FastAPI(title="experts_debate moderator", lifespan=lifespan)
    if cors_origins:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=cors_origins,
            allow_methods=["GET", "POST"],
            allow_headers=["content-type"],
        )
    limiter = Limiter(key_func=get_remote_address)  # behind a proxy, use X-Forwarded-For
    app.state.limiter = limiter
    background: set[asyncio.Task] = set()  # strong refs so tasks aren't garbage-collected
    app.state.background = background  # lifespan adds recovery and cancels on shutdown

    @app.exception_handler(RateLimitExceeded)
    async def _rl(_: Request, exc: RateLimitExceeded):
        return JSONResponse({"detail": f"rate limit exceeded: {exc.detail}"}, status_code=429)

    @app.get("/health")
    async def health() -> dict[str, str]:
        return {"status": "ok"}

    @app.post("/api/debates", status_code=202)
    @limiter.limit(rate_limit)
    async def create(request: Request, body: CreateDebate) -> dict[str, str]:
        if (
            await repo.count_since(datetime.now(UTC).replace(hour=0, minute=0, second=0))
            >= daily_cap
        ):
            raise HTTPException(429, "Daily debate limit reached, please try again tomorrow.")
        debate_id = await repo.create(body.idea_text, body.links, body.images)
        _start(runner.run(debate_id, body.idea_text, body.links))
        return {"id": str(debate_id), "status": "queued"}

    def _start(run: Coroutine[Any, Any, None]) -> None:
        task = asyncio.create_task(run)
        background.add(task)
        task.add_done_callback(background.discard)

    @app.post("/api/debates/{debate_id}/resume", status_code=202)
    @limiter.limit(RESUME_LIMIT)
    async def resume(request: Request, debate_id: uuid.UUID) -> dict[str, str]:
        d = await _get(debate_id)
        if not await repo.claim_paused(debate_id):
            raise HTTPException(409, "Only a paused debate can be finished.")
        bus.forget(str(debate_id))  # its old stream already ended with `done`
        _start(runner.run(debate_id, d.idea_text, d.idea_links, resume=True))
        return {"id": str(debate_id), "status": "running"}

    async def _get(debate_id: uuid.UUID) -> Debate:
        d = await repo.get(debate_id)
        if d is None:
            raise HTTPException(404, "debate not found")
        return d

    @app.get("/api/debates/{debate_id}")
    async def get_debate(debate_id: uuid.UUID) -> dict[str, Any]:
        return serialize(await _get(debate_id))

    @app.get("/api/debates")
    async def list_debates(ids: str = Query(default="", max_length=800)) -> list[dict[str, Any]]:
        out = []
        for raw in [i for i in ids.split(",") if i][:20]:
            try:
                d = await repo.get(uuid.UUID(raw))
            except ValueError:
                continue
            if d:
                out.append(serialize(d))
        return sorted(out, key=lambda x: x["created_at"], reverse=True)

    @app.get("/api/debates/{debate_id}/speech/{round_}/{index}")
    async def speech(debate_id: uuid.UUID, round_: int, index: int) -> JSONResponse:
        """The recorded voice of one scene line, with mouth shapes. Only saved lines can be
        spoken, so this cannot be used to synthesize arbitrary text."""
        d = await _get(debate_id)
        lines: list[dict[str, Any]] = next(
            (s["lines"] for s in d.scenes or [] if s["round"] == round_), []
        )
        if not 0 <= index < len(lines):
            raise HTTPException(404, "no such line")
        spoken = await runner.voice.speak(lines[index]) if runner.voice else None
        if spoken is None:
            raise HTTPException(503, "voices are not available")
        return JSONResponse(spoken, headers={"Cache-Control": "private, max-age=86400"})

    @app.get("/api/debates/{debate_id}/stream")
    async def stream(debate_id: uuid.UUID) -> StreamingResponse:
        d = await _get(debate_id)
        sid = str(debate_id)

        async def gen():
            if d.status in ("completed", "failed", "paused") and not bus.has_stream(sid):
                # finished earlier (or before a restart): one final event, client fetches the rest
                yield _sse({"type": "done", "status": d.status, "error": d.error})
                return
            async for ev in bus.subscribe(sid):
                yield _sse(ev)

        return StreamingResponse(
            gen(), media_type="text/event-stream", headers={"Cache-Control": "no-cache"}
        )

    return app


def _sse(event: dict[str, Any]) -> str:
    return f"event: {event.get('type', 'message')}\ndata: {json.dumps(event, default=str)}\n\n"
