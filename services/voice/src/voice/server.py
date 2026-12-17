import asyncio
import os
from pathlib import Path
from typing import Any, Protocol

from fastapi import FastAPI
from pydantic import BaseModel, Field

from experts_shared.auth import InternalSecretMiddleware
from experts_shared.schemas import Speaker as SpeakerName
from voice.engine import Speaker


class Engine(Protocol):
    def warm(self) -> None: ...
    def speak(self, speaker: str, text: str, mood: str) -> dict[str, Any]: ...


class Speak(BaseModel):
    speaker: SpeakerName
    text: str = Field(min_length=1, max_length=600)
    mood: str = "calm"


def create_app(engine: Engine, secret: str) -> FastAPI:
    app = FastAPI(title="experts_debate voice")

    @app.get("/health")
    async def health() -> dict[str, str]:
        return {"status": "ok"}

    @app.post("/warm")
    async def warm() -> dict[str, str]:
        """Load the model now, so the first line of a debate does not wait for it."""
        await asyncio.to_thread(engine.warm)
        return {"status": "ready"}

    @app.post("/speak")
    async def speak(body: Speak) -> dict[str, Any]:
        return await asyncio.to_thread(engine.speak, body.speaker, body.text, body.mood)

    app.add_middleware(InternalSecretMiddleware, secret=secret)
    return app


def app_from_env() -> FastAPI:
    engine = Speaker(
        Path(os.environ.get("VOICE_MODEL_DIR", "/models")),
        Path(os.environ.get("VOICE_CACHE_DIR", "/cache")),
    )
    return create_app(engine, os.environ.get("INTERNAL_SHARED_SECRET", "change-me"))
