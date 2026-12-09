import asyncio
import json

import httpx
import pytest
from langgraph.checkpoint.memory import MemorySaver

from app.api import MAX_IMAGE_CHARS, create_api
from app.events import EventBus
from app.graph import Deps
from app.runner import DebateRunner
from conftest import StubLLM

IDEA = {"idea_text": "A marketplace connecting dog walkers with dog owners and GPS tracking"}


def build(repo, gateway, urls, **kw):
    bus = EventBus()
    deps = Deps(llm=StubLLM(), gateway=gateway, agent_urls=urls, repo=repo)
    runner = DebateRunner(deps, MemorySaver(), bus)
    app = create_api(repo, runner, bus=bus, **kw)
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://api.test")


async def wait_done(c: httpx.AsyncClient, did: str) -> dict:
    for _ in range(100):
        d = (await c.get(f"/api/debates/{did}")).json()
        if d["status"] in ("completed", "failed"):
            return d
        await asyncio.sleep(0.05)
    raise AssertionError("debate did not finish")


async def test_create_then_poll_full_state(repo, make_gateway, urls) -> None:
    async with build(repo, make_gateway(), urls) as c:
        r = await c.post("/api/debates", json=IDEA)
        assert r.status_code == 202 and r.json()["status"] == "queued"
        d = await wait_done(c, r.json()["id"])
    assert d["status"] == "completed"
    assert d["verdict"] == "Build it"
    assert [x["round"] for x in d["rounds"]] == [1, 2]


async def test_sse_stream_replays_and_ends_with_done(repo, make_gateway, urls) -> None:
    async with build(repo, make_gateway(), urls) as c:
        did = (await c.post("/api/debates", json=IDEA)).json()["id"]
        async with c.stream("GET", f"/api/debates/{did}/stream") as r:
            assert r.headers["content-type"].startswith("text/event-stream")
            events = [
                json.loads(line.removeprefix("data: "))
                for line in [ln async for ln in r.aiter_lines()]
                if line.startswith("data: ")
            ]
    types = [e["type"] for e in events]
    assert types[0] == "status" and types[-1] == "done"
    assert events[-1]["status"] == "completed"
    nodes = [e["node"] for e in events if e["type"] == "node"]
    assert "select_agents" in nodes and nodes.count("call_agent") == 4 and "synthesize" in nodes


async def test_stream_of_finished_debate_after_restart_returns_done_once(
    repo, make_gateway, urls
) -> None:
    async with build(repo, make_gateway(), urls) as c:
        did = (await c.post("/api/debates", json=IDEA)).json()["id"]
        await wait_done(c, did)
    async with build(repo, make_gateway(), urls) as fresh:  # new process: empty event bus
        r = await fresh.get(f"/api/debates/{did}/stream")
    assert '"type": "done"' in r.text and "completed" in r.text


@pytest.mark.parametrize(
    "body",
    [
        {"idea_text": "short"},
        {"idea_text": "x" * 4001},
        {**IDEA, "links": ["http://a.test"] * 4},
        {**IDEA, "links": ["ftp://nope.test"]},
        {**IDEA, "images": ["a", "b", "c"]},
        {**IDEA, "images": ["x" * (MAX_IMAGE_CHARS + 1)]},
    ],
)
async def test_input_validation(repo, make_gateway, urls, body) -> None:
    async with build(repo, make_gateway(), urls) as c:
        assert (await c.post("/api/debates", json=body)).status_code == 422


async def test_per_ip_rate_limit(repo, make_gateway, urls) -> None:
    async with build(repo, make_gateway(), urls, rate_limit="2/hour") as c:
        codes = [(await c.post("/api/debates", json=IDEA)).status_code for _ in range(3)]
    assert codes == [202, 202, 429]


async def test_global_daily_cap(repo, make_gateway, urls) -> None:
    async with build(repo, make_gateway(), urls, daily_cap=1) as c:
        assert (await c.post("/api/debates", json=IDEA)).status_code == 202
        r = await c.post("/api/debates", json=IDEA)
    assert r.status_code == 429 and "tomorrow" in r.json()["detail"]


async def test_unknown_debate_404_and_list_by_ids(repo, make_gateway, urls) -> None:
    async with build(repo, make_gateway(), urls) as c:
        assert (await c.get("/api/debates/00000000-0000-0000-0000-000000000000")).status_code == 404
        did = (await c.post("/api/debates", json=IDEA)).json()["id"]
        await wait_done(c, did)
        listed = (await c.get(f"/api/debates?ids={did},not-a-uuid")).json()
    assert [d["id"] for d in listed] == [did]


async def test_cors_allows_configured_origin_only(repo, make_gateway, urls) -> None:
    bus = EventBus()
    deps = Deps(llm=StubLLM(), gateway=make_gateway(), agent_urls=urls, repo=repo)
    app = create_api(
        repo,
        DebateRunner(deps, MemorySaver(), bus),
        bus=bus,
        cors_origins=["http://localhost:3200"],
    )
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://api.test"
    ) as c:
        ok = await c.get("/health", headers={"origin": "http://localhost:3200"})
        bad = await c.get("/health", headers={"origin": "http://evil.test"})
    assert ok.headers["access-control-allow-origin"] == "http://localhost:3200"
    assert "access-control-allow-origin" not in bad.headers
