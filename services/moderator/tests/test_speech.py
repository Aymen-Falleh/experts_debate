"""A scene line can be heard through the API, and only a saved one."""

import json

import httpx
from langgraph.checkpoint.memory import MemorySaver

from app.api import create_api
from app.graph import Deps
from app.runner import DebateRunner
from app.voice import VoiceClient
from conftest import StubLLM

IDEA = "A marketplace connecting dog walkers with owners, with live GPS tracking"


async def test_lines_are_recorded_ahead_and_served(repo, make_gateway, urls) -> None:
    asked, up = [], {"ok": True}

    def voice(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/warm":
            return httpx.Response(200, json={})
        asked.append(json.loads(request.content)["text"])
        return httpx.Response(200 if up["ok"] else 500, json={"seconds": 1.5, "mouth": []})

    client = VoiceClient(
        "http://voice.test", "s", httpx.AsyncClient(transport=httpx.MockTransport(voice))
    )
    deps = Deps(llm=StubLLM(), gateway=make_gateway(), agent_urls=urls, repo=repo)
    runner = DebateRunner(deps, MemorySaver(), voice=client)
    did = await repo.create(IDEA, [])
    await runner.run(did, IDEA, [])
    for task in list(client._tasks):
        await task
    assert len(asked) == 8 and asked[:2] == ["So, Daniel?", "Yes."]

    api = httpx.ASGITransport(app=create_api(repo, runner, bus=runner.bus))
    async with httpx.AsyncClient(transport=api, base_url="http://api.test") as c:
        spoken = await c.get(f"/api/debates/{did}/speech/1/1")
        assert spoken.json()["seconds"] == 1.5 and asked[-1] == "Yes."
        assert (await c.get(f"/api/debates/{did}/speech/1/9")).status_code == 404
        up["ok"] = False
        assert (await c.get(f"/api/debates/{did}/speech/1/1")).status_code == 503
