import asyncio
import time
from collections import OrderedDict
from collections.abc import Callable
from typing import Any

CACHE_TTL = 3600
CACHE_MAX = 256


def _ddgs_text(query: str, max_results: int) -> list[dict[str, Any]]:
    from ddgs import DDGS
    from ddgs.exceptions import DDGSException

    results: list[dict[str, Any]] = []
    # "auto" mixes engines, and some return redirect paths ("/go/v1/...") instead of page links.
    # Yahoo returned real links when checked, so it gets a second try.
    for engine in ("auto", "yahoo"):
        try:
            results = DDGS().text(query, max_results=max_results, backend=engine) or results
        except DDGSException:
            continue
        if any(_is_link(r.get("href", "")) for r in results):
            break
    return results


def _is_link(url: str) -> bool:
    return url.startswith(("http://", "https://"))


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
            {
                "title": r.get("title", ""),
                "url": r.get("href", "") if _is_link(r.get("href", "")) else "",
                "snippet": r.get("body", ""),
            }
            for r in raw
        ]
        if not results:
            return []  # may be a temporary block, so do not remember it
        self._cache[key] = (time.monotonic(), results)
        if len(self._cache) > CACHE_MAX:
            self._cache.popitem(last=False)
        return results
