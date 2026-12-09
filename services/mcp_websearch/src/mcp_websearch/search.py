import asyncio
import time
from collections import OrderedDict
from collections.abc import Callable
from typing import Any

CACHE_TTL = 3600
CACHE_MAX = 256


def _ddgs_text(query: str, max_results: int) -> list[dict[str, Any]]:
    from ddgs import DDGS

    return list(DDGS().text(query, max_results=max_results))


class SearchService:
    """Keyless DuckDuckGo search with a 1h LRU cache to conserve quota and latency."""

    def __init__(self, backend: Callable[[str, int], list[dict[str, Any]]] = _ddgs_text) -> None:
        self.backend = backend
        self._cache: OrderedDict[str, tuple[float, list[dict[str, str]]]] = OrderedDict()

    async def search(self, query: str, max_results: int = 5) -> list[dict[str, str]]:
        key = query.strip().lower()
        hit = self._cache.get(key)
        if hit and time.monotonic() - hit[0] < CACHE_TTL:
            self._cache.move_to_end(key)
            return hit[1]
        try:
            raw = await asyncio.to_thread(self.backend, query, max_results)
        except Exception:
            return []  # grounding is optional: failure degrades to "no results"
        results = [
            {"title": r.get("title", ""), "url": r.get("href", ""), "snippet": r.get("body", "")}
            for r in raw
        ]
        self._cache[key] = (time.monotonic(), results)
        if len(self._cache) > CACHE_MAX:
            self._cache.popitem(last=False)
        return results
