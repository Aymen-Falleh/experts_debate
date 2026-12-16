"""Running out of model quota pauses a debate; finishing it only asks for what is missing."""

import asyncio

import groq
import httpx
import pytest
from langchain_core.runnables import RunnableLambda
from langgraph.checkpoint.memory import MemorySaver

from app.a2a_client import QuotaExhaustedError
from app.api import create_api
from app.graph import Deps
from app.runner import DebateRunner
from conftest import StubLLM
from experts_shared.schemas import Selection, Verdict

IDEA = "A marketplace connecting dog walkers with owners, with live GPS tracking"


def rate_limited() -> groq.RateLimitError:
    req = httpx.Request("POST", "https://api.groq.com")
    return groq.RateLimitError("429", response=httpx.Response(429, request=req), body=None)


class QuotaLLM(StubLLM):
    """StubLLM whose selection or verdict can be out of quota."""

    def __init__(self, empty_for: type | None = None) -> None:
        super().__init__()
        self.empty_for = empty_for

    def with_structured_output(self, schema, **kw):
        inner = super().with_structured_output(schema, **kw)

        def call(prompt):
            if self.empty_for is schema:
                raise rate_limited()
            return inner.invoke(prompt)

        return RunnableLambda(call)


def track(gateway, out_of_quota) -> list[tuple[str, int]]:
    """Records (agent, round) per call; `out_of_quota` decides which calls have no quota."""
    calls: list[tuple[str, int]] = []
    real = gateway.ask

    async def ask(url, payload):
        agent = url.removeprefix("http://agent-").removesuffix(".test")
        call = (agent, 2 if payload["prior_positions"] else 1)
        calls.append(call)
        if call in out_of_quota:
            raise QuotaExhaustedError(url)
        return await real(url, payload)

    gateway.ask = ask
    return calls


def make(repo, gateway, urls, llm=None, saver=None) -> DebateRunner:
    deps = Deps(llm=llm or StubLLM(), gateway=gateway, agent_urls=urls, repo=repo)
    return DebateRunner(deps, saver or MemorySaver())


def answers(d) -> set[tuple[str, int, str]]:
    return {(m.agent_name, r.round_number, m.availability) for r in d.rounds for m in r.messages}


@pytest.mark.parametrize("round_", [1, 2])
async def test_pause_mid_round_then_finish_asks_only_the_missing_expert(
    repo, make_gateway, urls, round_
) -> None:
    gw, empty = make_gateway(), {("engineer", round_)}
    calls = track(gw, empty)
    runner = make(repo, gw, urls)
    did = await repo.create(IDEA, [])
    await runner.run(did, IDEA, [])

    d = await repo.get(did)
    assert d.status == "paused" and "finish this debate" in d.error
    assert d.verdict is None
    assert ("engineer", round_, "unavailable") not in answers(d)  # not blamed for the quota
    assert ("product", round_, "ok") in answers(d)  # what was said is kept and visible

    empty.clear()
    before = len(calls)
    assert await repo.claim_paused(did)
    await runner.run(did, IDEA, [], resume=True)
    d = await repo.get(did)
    assert d.status == "completed" and d.verdict == "Build it" and d.error is None
    assert answers(d) == {(a, r, "ok") for a in ("product", "engineer") for r in (1, 2)}
    expected = [("engineer", round_)]
    if round_ == 1:
        expected += [("engineer", 2), ("product", 2)]
    assert sorted(calls[before:]) == sorted(expected)


async def test_pause_at_the_verdict_keeps_every_answer(repo, make_gateway, urls) -> None:
    gw, llm = make_gateway(), QuotaLLM(empty_for=Verdict)
    calls = track(gw, set())
    runner = make(repo, gw, urls, llm)
    did = await repo.create(IDEA, [])
    await runner.run(did, IDEA, [])
    assert (await repo.get(did)).status == "paused"
    assert len(calls) == 4

    llm.empty_for = None
    await runner.run(did, IDEA, [], resume=True)
    d = await repo.get(did)
    assert d.status == "completed" and d.verdict == "Build it"
    assert len(calls) == 4  # only the verdict was requested again
    assert len(answers(d)) == 4


async def test_pause_during_selection_then_finish(repo, make_gateway, urls) -> None:
    llm = QuotaLLM(empty_for=Selection)
    runner = make(repo, make_gateway(), urls, llm)
    did = await repo.create(IDEA, [])
    await runner.run(did, IDEA, [])
    assert (await repo.get(did)).status == "paused"
    llm.empty_for = None
    await runner.run(did, IDEA, [], resume=True)
    assert (await repo.get(did)).status == "completed"


async def test_still_out_of_quota_pauses_again_without_losing_anything(
    repo, make_gateway, urls
) -> None:
    gw = make_gateway()
    track(gw, {("engineer", 2)})
    runner = make(repo, gw, urls)
    did = await repo.create(IDEA, [])
    await runner.run(did, IDEA, [])
    first = answers(await repo.get(did))
    await runner.run(did, IDEA, [], resume=True)
    d = await repo.get(did)
    assert d.status == "paused" and answers(d) == first


async def test_paused_debate_can_be_finished_by_a_new_process(repo, make_gateway, urls) -> None:
    gw, empty, saver = make_gateway(), {("engineer", 2)}, MemorySaver()
    track(gw, empty)
    did = await repo.create(IDEA, [])
    await make(repo, gw, urls, saver=saver).run(did, IDEA, [])
    assert await repo.list_unfinished() == []  # a restart must not spend quota by itself
    empty.clear()
    await make(repo, gw, urls, saver=saver).run(did, IDEA, [], resume=True)
    assert (await repo.get(did)).status == "completed"


async def test_resume_endpoint(repo, make_gateway, urls) -> None:
    gw, empty = make_gateway(), {("engineer", 2)}
    track(gw, empty)
    runner = make(repo, gw, urls)
    app = create_api(repo, runner, bus=runner.bus)
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://api.test"
    ) as c:
        did = (await c.post("/api/debates", json={"idea_text": IDEA})).json()["id"]

        async def wait(status: str) -> dict:
            for _ in range(100):
                d = (await c.get(f"/api/debates/{did}")).json()
                if d["status"] == status:
                    return d
                await asyncio.sleep(0.05)
            raise AssertionError(f"never became {status}")

        d = await wait("paused")
        assert [len(r["messages"]) for r in d["rounds"]] == [2, 1]
        empty.clear()
        first, second = await asyncio.gather(
            *(c.post(f"/api/debates/{did}/resume") for _ in range(2))
        )
        assert sorted([first.status_code, second.status_code]) == [202, 409]  # double click
        stream = await c.get(f"/api/debates/{did}/stream")  # a fresh stream, replayed in full
        assert stream.text.count('"node": "call_agent"') == 4
        assert '"status": "completed"' in stream.text
        await wait("completed")
        assert (await c.post(f"/api/debates/{did}/resume")).status_code == 409
