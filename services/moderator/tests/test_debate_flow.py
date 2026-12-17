import asyncio
import threading

from langgraph.checkpoint.memory import MemorySaver

from app.graph import Deps
from app.runner import DebateRunner
from conftest import StubLLM

IDEA = "A marketplace connecting dog walkers with owners, with live GPS tracking"


async def run(repo, gateway, urls, llm=None, **kw):
    llm = llm or StubLLM()
    deps = Deps(llm=llm, gateway=gateway, agent_urls=urls, repo=repo, **kw)
    debate_id = await repo.create(IDEA, [])
    await DebateRunner(deps, MemorySaver()).run(debate_id, IDEA, [])
    return await repo.get(debate_id), llm


def msgs(debate):
    return {(r.round_number, m.agent_name): m for r in debate.rounds for m in r.messages}


async def test_happy_path_two_rounds_over_real_a2a(repo, make_gateway, urls) -> None:
    d, _ = await run(repo, make_gateway(), urls)
    assert d.status == "completed"
    assert d.selected_agents == ["product", "engineer"]
    m = msgs(d)
    assert set(m) == {(1, "product"), (1, "engineer"), (2, "product"), (2, "engineer")}
    assert "position" in m[(1, "product")].content and "ctx=False" in m[(1, "product")].content
    # round 2 really received the other agents' round-1 positions as context
    assert "rebuttal" in m[(2, "engineer")].content and "ctx=True" in m[(2, "engineer")].content
    assert d.verdict == "Build it"
    assert d.verdict_confidence == 0.6  # the stub says 0.8, but no reason has a source


async def test_agent_down_mid_debate_is_recorded_and_lowers_confidence(
    repo, make_gateway, urls
) -> None:
    # Cards are fetched fine (agent reachable), but we simulate failure only on task calls
    # by selecting an agent whose transport dies after discovery.
    gw = make_gateway()
    real_ask = gw.ask

    async def flaky(url, payload):
        if "engineer" in url:
            raise RuntimeError("boom")
        return await real_ask(url, payload)

    gw.ask = flaky
    d, llm = await run(repo, gw, urls)
    m = msgs(d)
    assert d.status == "completed"
    assert m[(1, "engineer")].availability == "unavailable"
    assert m[(2, "engineer")].availability == "unavailable"  # retried in round 2, still down
    assert m[(1, "product")].availability == "ok"
    assert d.verdict_confidence == 0.3  # 0.6 * 1/2
    assert "engineer" in llm.synth_prompt and "UNAVAILABLE" in llm.synth_prompt


async def test_card_fetch_failure_excludes_agent_not_debate(repo, make_gateway, urls) -> None:
    llm = StubLLM(selected=["product", "engineer", "sales"])
    d, _ = await run(repo, make_gateway(down={"sales"}), urls, llm=llm)
    assert d.status == "completed"
    assert "sales" not in d.selected_agents
    assert set(d.selected_agents) == {"product", "engineer"}


async def test_selection_failure_falls_back_to_all_reachable(repo, make_gateway, urls) -> None:
    d, _ = await run(repo, make_gateway(), urls, llm=StubLLM(fail_selection=True))
    assert d.status == "completed"
    assert len(d.selected_agents) == 5


async def test_agent_timeout_marks_unavailable(repo, make_gateway, urls) -> None:
    gw = make_gateway()

    async def slow(url, payload):
        await asyncio.sleep(1)

    gw.ask = slow
    d, _ = await run(repo, gw, urls, agent_timeout=0.05)
    assert all(m.availability == "unavailable" for m in msgs(d).values())
    assert d.status == "failed" and d.verdict_confidence is None


async def test_no_agents_reachable_marks_debate_failed(repo, make_gateway, urls) -> None:
    d, _ = await run(repo, make_gateway(down=set(urls)), urls)
    assert d.status == "failed"
    assert d.error.startswith("None of the experts could be reached")


async def test_max_rounds_is_configurable(repo, make_gateway, urls) -> None:
    d, _ = await run(repo, make_gateway(), urls, max_rounds=1)
    assert {r.round_number for r in d.rounds} == {1}


async def test_resume_after_crash_does_not_redo_agent_calls(repo, make_gateway, urls) -> None:
    gw = make_gateway()
    real_ask, calls = gw.ask, []

    async def counting(url, payload):
        calls.append(url)
        return await real_ask(url, payload)

    gw.ask = counting
    deps = Deps(llm=StubLLM(), gateway=gw, agent_urls=urls, repo=repo)
    runner = DebateRunner(deps, MemorySaver())
    debate_id = await repo.create(IDEA, [])

    real_save, boom = repo.save_result, {"left": 1}

    async def flaky_save(*a, **k):
        if boom["left"]:
            boom["left"] -= 1
            raise RuntimeError("db blip")
        return await real_save(*a, **k)

    repo.save_result = flaky_save
    await runner.run(debate_id, IDEA, [])
    assert (await repo.get(debate_id)).status == "failed"
    first_run_calls = len(calls)
    assert first_run_calls == 4

    await runner.run(debate_id, IDEA, [], resume=True)
    d = await repo.get(debate_id)
    assert d.status == "completed"
    assert len(calls) == first_run_calls  # agents were NOT called again


async def test_failed_synthesis_degrades_instead_of_failing_the_debate(
    repo, make_gateway, urls
) -> None:
    from langchain_core.runnables import RunnableLambda

    class BoomLLM(StubLLM):
        def with_structured_output(self, schema, **kw):
            if schema.__name__ == "Verdict":

                def boom(_):
                    raise RuntimeError("model wrote prose")

                return RunnableLambda(boom)
            return super().with_structured_output(schema, **kw)

    d, _ = await run(repo, make_gateway(), urls, llm=BoomLLM())
    assert d.status == "completed"
    assert d.verdict_confidence == 0.0
    assert "could not be generated" in d.verdict
    assert len(msgs(d)) == 4  # the transcript is preserved


async def test_slow_langfuse_does_not_delay_completion(
    repo, make_gateway, urls, monkeypatch
) -> None:
    release = threading.Event()
    monkeypatch.setattr("app.runner.publish_scores", lambda *a: release.wait(10))
    runner = DebateRunner(
        Deps(llm=StubLLM(), gateway=make_gateway(), agent_urls=urls, repo=repo), MemorySaver()
    )
    debate_id = await repo.create(IDEA, [])
    task = asyncio.create_task(runner.run(debate_id, IDEA, []))
    try:
        async with asyncio.timeout(5):
            events = [e async for e in runner.bus.subscribe(str(debate_id))]
        assert events[-1] == {"type": "done", "status": "completed", "error": None}
        assert not task.done()  # scores are still being sent
    finally:
        release.set()
        await task


async def test_unexpected_failure_hides_internals(repo, make_gateway, urls, monkeypatch) -> None:
    async def broken(*a, **k):
        raise RuntimeError("secret internals")

    monkeypatch.setattr(repo, "save_result", broken)
    d, _ = await run(repo, make_gateway(), urls)
    assert d.status == "failed" and "secret" not in d.error and "try again" in d.error


async def test_debate_without_any_answer_fails_instead_of_inventing_a_verdict(
    repo, make_gateway, urls
) -> None:
    gw = make_gateway()

    async def limited(url, payload):
        raise RuntimeError("429")

    gw.ask = limited
    d, _ = await run(repo, gw, urls)
    assert d.status == "failed" and d.verdict is None
    assert "None of the experts could answer" in d.error


async def test_verdict_prompt_shows_each_stance(repo, make_gateway, urls) -> None:
    _, llm = await run(repo, make_gateway(), urls)
    assert "[round 1] Leo (engineer): [support]" in llm.synth_prompt


async def test_verdict_points_are_saved_and_must_credit_someone_who_spoke(
    repo, make_gateway, urls
) -> None:
    d, _ = await run(repo, make_gateway(), urls)  # the panel is product and engineer
    assert [(p["text"], p["expert"]) for p in d.verdict_points] == [("Clear demand", "product")]
    assert d.decision == "go" and d.first_test == "Ask ten owners"


async def test_each_round_is_staged_and_the_moderator_speaks_the_verdict(
    repo, make_gateway, urls
) -> None:
    d, llm = await run(repo, make_gateway(), urls)
    assert [(s["round"], len(s["lines"])) for s in d.scenes] == [(1, 3), (2, 3), (3, 2)]
    assert d.scenes[2]["lines"][1]["text"] == "Build it"
    assert "So, Daniel?" not in llm.scene_prompts[0] and "So, Daniel?" in llm.scene_prompts[1]


async def test_a_failed_scene_plays_the_original_answers(repo, make_gateway, urls) -> None:
    class NoScene(StubLLM):
        def scene(self, pv):
            raise RuntimeError("model wrote prose")

    d, _ = await run(repo, make_gateway(), urls, llm=NoScene())
    assert d.status == "completed"
    spoken = {line["speaker"] for line in d.scenes[0]["lines"]}
    assert spoken == {"moderator", "product", "engineer"}


def test_the_verdict_does_not_repeat_the_decision() -> None:
    from app.graph import REPEATED_DECISION

    for text in (
        "Margins are too thin. Do not build this app.",
        "Margins are too thin. Cancel this concept.",
    ):
        assert REPEATED_DECISION.sub("", text) == "Margins are too thin."
    kept = "Do not sell to schools; sell to parents."
    assert REPEATED_DECISION.sub("", kept) == kept
