"""Talks real MCP over HTTP (streamable) to the server, via langchain-mcp-adapters."""

import socket
import threading
import time

import pytest
import uvicorn
from langchain_mcp_adapters.client import MultiServerMCPClient
from mcp_link_reader.server import create_app

SECRET = "proto-secret"


@pytest.fixture
def server(monkeypatch):
    monkeypatch.setenv("INTERNAL_SHARED_SECRET", SECRET)
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    srv = uvicorn.Server(uvicorn.Config(create_app(), port=port, log_level="error"))
    t = threading.Thread(target=srv.run, daemon=True)
    t.start()
    while not srv.started:
        time.sleep(0.05)
    yield f"http://127.0.0.1:{port}/mcp"
    srv.should_exit = True
    t.join(timeout=5)


async def test_lists_tool_and_rejects_private_url(server) -> None:
    client = MultiServerMCPClient(
        {
            "lr": {
                "transport": "streamable_http",
                "url": server,
                "headers": {"x-internal-secret": SECRET},
            }
        }
    )
    tools = await client.get_tools()
    assert [t.name for t in tools] == ["read_url"]
    out = await tools[0].ainvoke({"url": "http://169.254.169.254/latest/meta-data"})
    assert "URL rejected" in str(out)


async def test_wrong_or_missing_secret_is_refused(server) -> None:
    import httpx

    async with httpx.AsyncClient() as http:
        assert (await http.post(server, json={})).status_code == 401
        bad = await http.post(server, json={}, headers={"x-internal-secret": "bad"})
        assert bad.status_code == 401


async def test_empty_page_returns_explicit_message(server, monkeypatch) -> None:
    from mcp_link_reader import server as srv

    async def empty(url: str) -> str:
        return ""

    monkeypatch.setattr(srv, "fetch_text", empty)
    client = MultiServerMCPClient(
        {
            "lr": {
                "transport": "streamable_http",
                "url": server,
                "headers": {"x-internal-secret": SECRET},
            }
        }
    )
    tools = await client.get_tools()
    out = await tools[0].ainvoke({"url": "https://example.com"})
    assert "No readable text" in str(out)
