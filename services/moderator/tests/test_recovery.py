from datetime import UTC, datetime, timedelta

from langgraph.checkpoint.memory import MemorySaver

from app.db import Debate
from app.graph import Deps
from app.runner import DebateRunner
from conftest import StubLLM

IDEA = "A marketplace connecting dog walkers with owners, with live GPS tracking"


def make_runner(repo, gateway, urls, saver=None) -> DebateRunner:
    deps = Deps(llm=StubLLM(), gateway=gateway, agent_urls=urls, repo=repo)
    return DebateRunner(deps, saver or MemorySaver())


def count_calls(gateway) -> list[str]:
    calls, real_ask = [], gateway.ask

    async def counting(url, payload):
        calls.append(url)
        return await real_ask(url, payload)

    gateway.ask = counting
    return calls


async def test_resumes_from_checkpoint_and_replays_finished_steps(
    repo, make_gateway, urls, monkeypatch
) -> None:
    gw, saver = make_gateway(), MemorySaver()
    calls = count_calls(gw)
    did = await repo.create(IDEA, [])
    with monkeypatch.context() as m:

        async def crash(*a, **k):
            raise RuntimeError("process died")

        m.setattr(repo, "save_result", crash)
        await make_runner(repo, gw, urls, saver).run(did, IDEA, [])
    await repo.set_status(did, "running")  # what a killed process leaves behind
    assert len(calls) == 4

    fresh = make_runner(repo, gw, urls, saver)  # new process: empty event bus
    await fresh.recover(await repo.list_unfinished())

    assert (await repo.get(did)).status == "completed"
    assert len(calls) == 4  # finished agents were not called again
    events = [e async for e in fresh.bus.subscribe(str(did))]
    nodes = [e.get("node") for e in events]
    assert nodes.count("call_agent") == 4 and "select_agents" in nodes and "synthesize" in nodes
    assert events[-1]["status"] == "completed"


async def test_debate_without_checkpoint_starts_from_the_beginning(
    repo, make_gateway, urls
) -> None:
    did = await repo.create(IDEA, [])
    await make_runner(repo, make_gateway(), urls).recover(await repo.list_unfinished())
    d = await repo.get(did)
    assert d.status == "completed" and len(d.rounds) == 2


async def test_old_debate_is_failed_with_a_readable_message(repo, make_gateway, urls) -> None:
    gw = make_gateway()
    calls = count_calls(gw)
    did = await repo.create(IDEA, [])
    async with repo.sessions() as s, s.begin():
        (await s.get(Debate, did)).created_at = datetime.now(UTC) - timedelta(hours=2)
    await make_runner(repo, gw, urls).recover(await repo.list_unfinished())
    d = await repo.get(did)
    assert d.status == "failed" and "too old to resume" in d.error
    assert calls == []


async def test_one_broken_debate_does_not_block_the_next(repo, make_gateway, urls) -> None:
    first, second = await repo.create(IDEA, []), await repo.create(IDEA, [])
    runner = make_runner(repo, make_gateway(), urls)
    real_run = runner.run

    async def flaky(debate_id, *a, **k):
        if debate_id == first:
            raise RuntimeError("boom")
        await real_run(debate_id, *a, **k)

    runner.run = flaky
    await runner.recover(await repo.list_unfinished())
    assert (await repo.get(second)).status == "completed"


async def test_finished_debates_are_not_listed(repo, make_gateway, urls) -> None:
    did = await repo.create(IDEA, [])
    await make_runner(repo, make_gateway(), urls).run(did, IDEA, [])
    assert await repo.list_unfinished() == []
