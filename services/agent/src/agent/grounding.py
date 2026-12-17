"""Web research for round 1. Failure here must never fail the agent.

The model only writes the search queries. Code runs them, opens the best pages and keeps the
passages that matter, so a round of research costs one model request and every source is known.
"""

import asyncio
import json
import logging
import re
from typing import Any, Protocol

from langchain_core.language_models import BaseChatModel
from langchain_mcp_adapters.client import MultiServerMCPClient

from agent.roles import Role
from experts_shared.evidence import Source, domain
from experts_shared.prompts import build_queries_prompt
from experts_shared.schemas import Queries
from experts_shared.structured import structured
from experts_shared.tracing import build_run_config

log = logging.getLogger(__name__)

PAGES_TO_READ = 5
PAGE_TIMEOUT_SECONDS = 7.0
MAX_SOURCES = 9
PASSAGE_CHARS = 900  # from a page we opened
SNIPPET_CHARS = 300  # from a search result we did not open
AD_LINK = re.compile(r"bing\.com/aclick|duckduckgo\.com/y\.js|googleadservices|doubleclick")
UNREAD = ("ERROR", "No readable text")  # see mcp_link_reader.server


def _texts(result: Any) -> list[str]:
    """Text blocks of an MCP tool result."""
    blocks = result if isinstance(result, list) else [result]
    return [str(b.get("text", "")) if isinstance(b, dict) else str(b) for b in blocks]


def parse_hits(result: Any) -> list[Source]:
    hits: list[Source] = []
    for text in _texts(result):
        try:
            data = json.loads(text)
        except ValueError:
            continue
        for hit in data if isinstance(data, list) else [data]:
            if (
                isinstance(hit, dict)
                and str(hit.get("url", "")).startswith(("http://", "https://"))
                and not AD_LINK.search(hit["url"])
            ):
                hits.append(
                    {
                        "url": hit["url"],
                        "title": str(hit.get("title") or "")[:140],
                        "text": str(hit.get("snippet") or "")[:SNIPPET_CHARS],
                    }
                )
    return hits


def best_passages(page: str, query: str, limit: int = PASSAGE_CHARS) -> str:
    """The paragraphs that share most words with the query, favouring concrete figures."""
    words = {w for w in re.findall(r"\w{4,}", query.lower())}
    paragraphs = [p.strip() for p in re.split(r"\n+", page) if len(p.strip()) > 40]

    def score(p: str) -> float:
        low = p.lower()
        return sum(w in low for w in words) + min(len(re.findall(r"\d+", p)), 4) * 0.5

    chosen: list[int] = []
    used = 0
    for i in sorted(range(len(paragraphs)), key=lambda i: -score(paragraphs[i])):
        if used >= limit:
            break
        chosen.append(i)
        used += len(paragraphs[i])
    return " … ".join(paragraphs[i][:limit] for i in sorted(chosen))[: limit + 60]


class Grounder(Protocol):
    async def gather(
        self, *, role: Role, idea: str, links: list[str], debate_id: str
    ) -> list[dict[str, Any]]:
        """What was looked up: [{"tool", "summary", "sources": [Source]}], best sources first."""
        ...


class McpGrounder:
    def __init__(self, llm: BaseChatModel, connections: dict[str, Any]) -> None:
        self.llm = llm
        self.connections = connections

    async def gather(self, *, role, idea, links, debate_id):
        try:
            found = await MultiServerMCPClient(self.connections).get_tools()
            tools = {t.name: t for t in found}
            queries = await self._plan(role, idea, debate_id)
            read_links, searches = await asyncio.gather(
                asyncio.gather(*(self._read(tools, url, idea) for url in links)),
                asyncio.gather(*(self._search(tools, q) for q in queries)),
            )
        except Exception:
            log.warning("research failed; continuing without it", exc_info=True)
            return []

        # Open the top result of each search (different sites), and keep the rest as snippets.
        to_open: dict[str, tuple[Source, str]] = {}
        for rank in range(5):
            for query, hits in zip(queries, searches, strict=True):
                if rank < len(hits) and len(to_open) < PAGES_TO_READ:
                    to_open.setdefault(domain(hits[rank]["url"]), (hits[rank], query))
        pages = await asyncio.gather(*(self._read(tools, h["url"], q) for h, q in to_open.values()))
        for (hit, _), page in zip(to_open.values(), pages, strict=True):
            if page:
                hit["text"] = page["text"]
        opened = [h for h, _ in to_open.values()]
        rest = [h for rank in range(5) for hits in searches for h in hits[rank : rank + 1]]

        own = [page for page in read_links if page]
        seen = {s["url"] for s in own}
        web: list[Source] = []
        for hit in [*opened, *rest]:
            if hit["url"] not in seen and hit["text"] and len(own) + len(web) < MAX_SOURCES:
                seen.add(hit["url"])
                web.append(hit)
        used = []
        if own:
            used.append({"tool": "read_url", "summary": "The links you added", "sources": own})
        if web:
            used.append({"tool": "search", "summary": "; ".join(queries), "sources": web})
        return used

    async def _plan(self, role: Role, idea: str, debate_id: str) -> list[str]:
        cfg = build_run_config(debate_id=debate_id, run_name=f"{role.id}-queries", tags=[role.id])
        prompt = await asyncio.to_thread(build_queries_prompt)
        try:
            plan = await (prompt | structured(self.llm, Queries)).ainvoke(
                {"role": role.display_name, "research": role.research, "idea": idea}, cfg
            )
            return [q.strip() for q in plan.queries if q.strip()]
        except Exception:
            log.warning("could not plan searches; searching for the idea itself", exc_info=True)
            return [" ".join(idea.split()[:12])]

    async def _search(self, tools: dict[str, Any], query: str) -> list[Source]:
        if "search" not in tools:
            return []
        try:
            return parse_hits(await tools["search"].ainvoke({"query": query}))
        except Exception:
            log.warning("search failed: %s", query, exc_info=True)
            return []

    async def _read(self, tools: dict[str, Any], url: str, query: str) -> Source | None:
        if "read_url" not in tools:
            return None
        try:
            async with asyncio.timeout(PAGE_TIMEOUT_SECONDS):
                text = "\n".join(_texts(await tools["read_url"].ainvoke({"url": url})))
        except Exception:
            return None
        passages = "" if text.startswith(UNREAD) else best_passages(text, query)
        return {"url": url, "title": "", "text": passages} if passages else None
