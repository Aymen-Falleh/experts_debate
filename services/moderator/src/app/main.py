"""Process entrypoint: wires settings, DB, LLM, A2A gateway, checkpointer and the API."""

import asyncio
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.a2a_client import A2AGateway
from app.api import create_api
from app.checkpoint import postgres_checkpointer
from app.config import agent_urls_from_env
from app.db import make_session_factory
from app.events import EventBus
from app.graph import Deps
from app.repo import DebateRepo
from app.runner import DebateRunner
from app.voice import VoiceClient
from experts_shared.llm import get_chat_model
from experts_shared.logging import configure_logging
from experts_shared.settings import get_settings


def app_from_env() -> FastAPI:
    configure_logging()
    s = get_settings()
    if s.internal_shared_secret in ("", "change-me", "dev-secret-change-me"):
        logging.getLogger(__name__).warning(
            "INTERNAL_SHARED_SECRET is a default value; set a strong secret outside local dev"
        )
    repo = DebateRepo(make_session_factory(s.database_url))
    deps = Deps(
        llm=get_chat_model(),
        gateway=A2AGateway(s.internal_shared_secret),
        agent_urls=agent_urls_from_env(),
        repo=repo,
        max_rounds=s.max_rounds,
        agent_timeout=s.agent_call_timeout_seconds,
    )
    bus = EventBus()
    runner = DebateRunner(deps, bus=bus, voice=VoiceClient(s.voice_url, s.internal_shared_secret))

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        async with postgres_checkpointer() as cp:
            runner.set_checkpointer(cp)
            tasks: set[asyncio.Task] = app.state.background
            # Listed before serving, so a new debate is never mistaken for an interrupted one.
            tasks.add(asyncio.create_task(runner.recover(await repo.list_unfinished())))
            yield
            # Cancel before the checkpointer closes: otherwise running debates would hit a closed
            # connection and be saved as failed instead of being recovered on the next start.
            for t in tasks:
                t.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)

    return create_api(
        repo,
        runner,
        bus=bus,
        rate_limit=f"{s.rate_limit_debates_per_ip_per_hour}/hour",
        daily_cap=s.daily_global_debate_cap,
        lifespan=lifespan,
        cors_origins=[o for o in s.cors_origins.split(",") if o],
    )
