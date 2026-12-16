"""Optional tool-grounded research for round 1. Failure here must never fail the agent."""

import json
import logging
from typing import Any, Protocol

from langchain.agents import create_agent
from langchain_core.language_models import BaseChatModel
from langchain_core.messages import AIMessage, ToolMessage
from langchain_mcp_adapters.client import MultiServerMCPClient

from experts_shared.tracing import build_run_config

log = logging.getLogger(__name__)

RESEARCH_PROMPT = """\
You research for the {role} expert. Make at most 2 tool calls total.
- If the idea includes links, call read_url on the most relevant one.
- Otherwise call search once for market evidence (competitors, pricing, demand).
Then reply with <=80 words of concrete findings only. If tools return nothing useful, say so."""


def extract_sources(msg: ToolMessage, args: dict[str, Any]) -> list[dict[str, str]]:
    """Web pages behind a tool result, for display: search hits, or the URL that was read."""
    found: dict[str, str] = {}
    unread = msg.text.startswith(("ERROR", "No readable text"))  # see mcp_link_reader.server
    if isinstance(args.get("url"), str) and not unread:
        found[args["url"]] = ""
    blocks = msg.content if isinstance(msg.content, list) else [msg.content]
    for block in blocks:
        text = block.get("text", "") if isinstance(block, dict) else block
        try:
            data = json.loads(text)
        except (TypeError, ValueError):
            continue
        for hit in data if isinstance(data, list) else [data]:
            if isinstance(hit, dict) and isinstance(hit.get("url"), str):
                found[hit["url"]] = str(hit.get("title") or "")
    return [
        {"url": url, "title": title}
        for url, title in found.items()
        if url.startswith(("http://", "https://"))
    ][:5]


class Grounder(Protocol):
    async def gather(
        self, *, role: str, idea: str, links: list[str], debate_id: str
    ) -> tuple[str, list[dict[str, Any]]]: ...


class McpGrounder:
    def __init__(self, llm: BaseChatModel, connections: dict[str, Any]) -> None:
        self.llm = llm
        self.connections = connections

    async def gather(self, *, role, idea, links, debate_id):
        try:
            tools = await MultiServerMCPClient(self.connections).get_tools()
            agent = create_agent(self.llm, tools, system_prompt=RESEARCH_PROMPT.format(role=role))
            cfg = build_run_config(debate_id=debate_id, run_name=f"{role}-research", tags=[role])
            cfg["recursion_limit"] = 8
            user = f"Idea: {idea}\nLinks: {', '.join(links) if links else 'none'}"
            out = await agent.ainvoke({"messages": [("user", user)]}, cfg)  # type: ignore[call-overload]
        except Exception:
            log.warning("grounding failed; continuing without it", exc_info=True)
            return "", []
        msgs = out["messages"]
        calls = {c["id"]: c["args"] for m in msgs if isinstance(m, AIMessage) for c in m.tool_calls}
        used = [
            {
                "tool": m.name,
                "summary": str(m.content)[:300],
                "sources": extract_sources(m, calls.get(m.tool_call_id, {})),
            }
            for m in msgs
            if isinstance(m, ToolMessage)
        ]
        return str(msgs[-1].content), used
