"""In-process pub/sub for live debate progress (SSE). Each debate keeps a bounded replay
buffer so a client that connects mid-run still sees earlier events. Swap for Redis pub/sub
when the runner moves to a separate worker process."""

import asyncio
from collections import defaultdict
from typing import Any

MAX_HISTORY = 200


class EventBus:
    def __init__(self) -> None:
        self._history: dict[str, list[dict[str, Any]]] = defaultdict(list)
        self._subs: dict[str, list[asyncio.Queue]] = defaultdict(list)
        self._closed: set[str] = set()

    def publish(self, debate_id: str, event: dict[str, Any]) -> None:
        h = self._history[debate_id]
        if len(h) < MAX_HISTORY:
            h.append(event)
        for q in self._subs[debate_id]:
            q.put_nowait(event)
        if event.get("type") == "done":
            self._closed.add(debate_id)

    def has_stream(self, debate_id: str) -> bool:
        return debate_id in self._history

    async def subscribe(self, debate_id: str):
        """Yields replayed events, then live ones, ending after the 'done' event."""
        q: asyncio.Queue = asyncio.Queue()
        replay = list(self._history[debate_id])
        self._subs[debate_id].append(q)
        try:
            for ev in replay:
                yield ev
                if ev.get("type") == "done":
                    return
            while True:
                ev = await q.get()
                yield ev
                if ev.get("type") == "done":
                    return
        finally:
            self._subs[debate_id].remove(q)

    def forget(self, debate_id: str) -> None:
        """Free memory once nobody needs the replay (called after a grace period)."""
        self._history.pop(debate_id, None)
        self._subs.pop(debate_id, None)
        self._closed.discard(debate_id)
