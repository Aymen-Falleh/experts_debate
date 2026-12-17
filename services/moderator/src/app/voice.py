"""Client for the voice service. Voices are optional: without them the room plays silently."""

import asyncio
import logging
from collections.abc import Coroutine
from typing import Any

import httpx

log = logging.getLogger(__name__)


class VoiceClient:
    def __init__(self, url: str, secret: str, http: httpx.AsyncClient | None = None) -> None:
        self.url = url.rstrip("/")
        self._http = http or httpx.AsyncClient(timeout=60)
        self._secret = secret
        self._ahead = asyncio.Lock()  # prepare one line at a time, so a listener never queues long
        self._tasks: set[asyncio.Task] = set()

    async def speak(self, line: dict[str, Any]) -> dict[str, Any] | None:
        if not self.url:
            return None
        try:
            r = await self._http.post(
                f"{self.url}/speak",
                json={"speaker": line["speaker"], "text": line["text"], "mood": line["mood"]},
                headers={"x-internal-secret": self._secret},
            )
            r.raise_for_status()
            return r.json()
        except httpx.HTTPError as exc:
            log.warning("no voice for a line: %r", exc)
            return None

    def warm(self) -> None:
        """Called when a debate starts; the first line is then about half a minute away."""
        if self.url:
            self._keep(self._warm())

    async def _warm(self) -> None:
        try:
            await self._http.post(f"{self.url}/warm", headers={"x-internal-secret": self._secret})
        except httpx.HTTPError as exc:
            log.warning("voice service is not ready: %r", exc)

    def _keep(self, work: Coroutine[Any, Any, None]) -> None:
        task = asyncio.create_task(work)
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)

    def prepare(self, scenes: list[dict[str, Any]]) -> None:
        """Have the lines recorded before anyone asks for them; the service caches the result."""
        if self.url and scenes:
            self._keep(self._prepare([x for s in scenes for x in s["lines"]]))

    async def _prepare(self, lines: list[dict[str, Any]]) -> None:
        async with self._ahead:
            for line in lines:
                if await self.speak(line) is None:
                    return  # the service is down: do not try every line
