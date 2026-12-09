from agent.grounding import McpGrounder


async def test_grounding_failure_degrades_to_empty(monkeypatch) -> None:
    # Unreachable MCP server: the agent must proceed without research, not crash.
    g = McpGrounder(
        llm=None,
        connections={"x": {"transport": "streamable_http", "url": "http://127.0.0.1:1/mcp"}},
    )
    assert await g.gather(role="Product", idea="i", links=[], debate_id="d") == ("", [])
