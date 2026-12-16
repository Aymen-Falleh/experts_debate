from agent.grounding import McpGrounder


async def test_grounding_failure_degrades_to_empty(monkeypatch) -> None:
    # Unreachable MCP server: the agent must proceed without research, not crash.
    g = McpGrounder(
        llm=None,
        connections={"x": {"transport": "streamable_http", "url": "http://127.0.0.1:1/mcp"}},
    )
    assert await g.gather(role="Product", idea="i", links=[], debate_id="d") == ("", [])


def test_sources_come_from_search_hits_and_read_urls() -> None:
    from agent.grounding import extract_sources
    from langchain_core.messages import ToolMessage

    hits = [
        {"type": "text", "text": '{"title": "Prices", "url": "https://a.test/p", "snippet": "x"}'},
        {"type": "text", "text": '{"title": "Bad", "url": "javascript:alert(1)"}'},
    ]
    search = ToolMessage(content=hits, tool_call_id="1", name="search")
    assert extract_sources(search, {"query": "q"}) == [
        {"url": "https://a.test/p", "title": "Prices"}
    ]
    read = ToolMessage(content="plain page text", tool_call_id="2", name="read_url")
    assert extract_sources(read, {"url": "https://b.test"}) == [
        {"url": "https://b.test", "title": ""}
    ]
    failed = ToolMessage(content="ERROR: could not read URL", tool_call_id="3", name="read_url")
    assert extract_sources(failed, {"url": "https://c.test"}) == []
