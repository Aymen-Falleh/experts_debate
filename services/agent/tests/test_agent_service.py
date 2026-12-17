import json

import httpx
import pytest
from a2a.client import ClientConfig, create_client
from a2a.helpers import new_text_message
from a2a.types import Role as A2ARole
from a2a.types import SendMessageRequest
from agent.executor import SOURCE_NUMBER
from agent.main import create_app
from agent.roles import available_roles, load_role
from langchain_core.runnables import RunnableLambda

from experts_shared.schemas import Position, Reason

SECRET = "test-secret"
BASE = "http://agent.test"


def fake_chain_factory(rebuttal: bool):
    def _run(inputs: dict) -> Position:
        tag = "rebuttal" if rebuttal else "position"
        return Position(
            stance="mixed",
            summary=f"{inputs['role']} {tag}: {inputs['idea'][:20]} | ctx={bool(inputs['context'])}",
            reasons=[
                Reason(text="Rover charges per booking", source=1),
                Reason(text="People love dogs", source=1),
            ],
            confidence=0.6,
        )

    return RunnableLambda(_run)


def make_client(role_id: str = "engineer", secret: str = SECRET) -> httpx.AsyncClient:
    app = create_app(load_role(role_id), BASE, chain_factory=fake_chain_factory, secret=SECRET)
    return httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url=BASE, headers={"x-internal-secret": secret}
    )


def test_all_five_roles_load() -> None:
    assert set(available_roles()) == {"marketing", "sales", "product", "teamlead", "engineer"}


async def test_health_is_public_but_card_requires_secret() -> None:
    async with make_client(secret="wrong") as http:
        assert (await http.get("/health")).status_code == 200
        assert (await http.get("/.well-known/agent-card.json")).status_code == 401


async def test_agent_card_exposes_skill() -> None:
    async with make_client() as http:
        card = (await http.get("/.well-known/agent-card.json")).json()
    assert card["name"] == "Engineer Expert"
    assert card["skills"][0]["id"] == "technical-feasibility"


@pytest.mark.parametrize(
    "prior,expected", [(None, "position"), ({"product": "cut scope"}, "rebuttal")]
)
async def test_a2a_round_trip(prior, expected) -> None:
    async with make_client() as http:
        client = await create_client(
            BASE, client_config=ClientConfig(httpx_client=http, streaming=False)
        )
        payload = {"debate_id": "d1", "idea": "A marketplace for dog walkers"}
        if prior:
            payload["prior_positions"] = prior
        req = SendMessageRequest(
            message=new_text_message(json.dumps(payload), role=A2ARole.ROLE_USER)
        )
        texts = []
        async for resp in client.send_message(req):
            texts.append(resp)
    assert texts, "no response received"
    assert expected in str(texts[-1])


ROVER = {"url": "https://rover.test", "title": "Rover", "text": "Rover charges 15% per booking"}


class FakeGrounder:
    def __init__(self, fail: bool = False) -> None:
        self.calls = 0
        self.fail = fail

    async def gather(self, *, role, idea, links, debate_id):
        self.calls += 1
        return [{"tool": "search", "summary": "rover", "sources": [ROVER]}]


async def _ask(app, payload) -> dict:
    http = httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url=BASE,
        headers={"x-internal-secret": SECRET},
    )
    async with http:
        client = await create_client(
            BASE, client_config=ClientConfig(httpx_client=http, streaming=False)
        )
        req = SendMessageRequest(
            message=new_text_message(json.dumps(payload), role=A2ARole.ROLE_USER)
        )
        from a2a.helpers import get_data_parts

        async for resp in client.send_message(req):
            if resp.HasField("message"):
                return dict(get_data_parts(resp.message.parts)[0])
    raise AssertionError("no reply")


async def test_round1_uses_grounding_and_reports_it() -> None:
    g = FakeGrounder()
    app = create_app(load_role("marketing"), BASE, fake_chain_factory, secret=SECRET, grounder=g)
    out = await _ask(
        app, {"debate_id": "d", "idea": "dog walkers marketplace", "links": ["https://x.test"]}
    )
    assert g.calls == 1
    assert out["grounding_used"][0]["tool"] == "search"
    assert "ctx=True" in out["summary"]  # the sources reached the prompt
    # A supported claim links to its source; an unrelated one does not.
    assert [r["source"] for r in out["reasons"]] == [ROVER, None]


async def test_rebuttal_may_cite_what_the_others_found() -> None:
    app = create_app(load_role("sales"), BASE, fake_chain_factory, secret=SECRET)
    payload = {"debate_id": "d", "idea": "x", "prior_positions": {"a": "b"}, "evidence": [ROVER]}
    assert (await _ask(app, payload))["reasons"][0]["source"] == ROVER


async def test_rebuttal_skips_grounding() -> None:
    g = FakeGrounder()
    app = create_app(load_role("marketing"), BASE, fake_chain_factory, secret=SECRET, grounder=g)
    out = await _ask(
        app, {"debate_id": "d", "idea": "dog walkers", "prior_positions": {"sales": "x"}}
    )
    assert g.calls == 0
    assert out["grounding_used"] == []


class SlowGrounder:
    async def gather(self, *, role, idea, links, debate_id):
        import asyncio

        await asyncio.sleep(5)
        return []


async def test_research_over_budget_still_answers(monkeypatch) -> None:
    from experts_shared import settings

    monkeypatch.setenv("GROUNDING_BUDGET_SECONDS", "0.05")
    settings.get_settings.cache_clear()
    app = create_app(
        load_role("marketing"), BASE, fake_chain_factory, secret=SECRET, grounder=SlowGrounder()
    )
    out = await _ask(app, {"debate_id": "d", "idea": "dog walkers marketplace"})
    assert out["grounding_used"] == []
    assert "ctx=False" in out["summary"]  # answered without research notes


async def test_out_of_quota_is_reported_to_the_moderator_not_raised() -> None:
    import groq

    def no_quota(_rebuttal: bool):
        def _run(_):
            req = httpx.Request("POST", "https://api.groq.com")
            raise groq.RateLimitError("429", response=httpx.Response(429, request=req), body=None)

        return RunnableLambda(_run)

    app = create_app(load_role("sales"), BASE, chain_factory=no_quota, secret=SECRET)
    assert await _ask(app, {"debate_id": "d", "idea": "x"}) == {"agent": "sales", "error": "quota"}


async def test_made_up_statistics_get_one_retry_and_are_then_cut() -> None:
    asked = []

    def stubborn(_rebuttal: bool):
        def _run(inputs: dict) -> Position:
            asked.append(inputs["context"])
            return Position(
                stance="oppose",
                summary="Owners will not pay. Surveys show 73% refuse.",
                reasons=[Reason(text="73% refuse to pay"), Reason(text="Rivals are free")],
                confidence=0.6,
            )

        return RunnableLambda(_run)

    app = create_app(load_role("sales"), BASE, chain_factory=stubborn, secret=SECRET)
    out = await _ask(app, {"debate_id": "d", "idea": "x"})
    assert len(asked) == 2 and "73" in asked[1]
    assert out["summary"] == "Owners will not pay."
    assert [r["text"] for r in out["reasons"]] == ["Rivals are free"]


def test_source_numbers_are_not_left_in_the_text() -> None:
    text = "Grows 9% (source\u202f2), like kits (about $25, source 5) and others [3]."
    assert SOURCE_NUMBER.sub("", text) == "Grows 9%, like kits (about $25) and others."
