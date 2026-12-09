import json

import httpx
import pytest
from a2a.client import ClientConfig, create_client
from a2a.helpers import new_text_message
from a2a.types import Role as A2ARole
from a2a.types import SendMessageRequest
from agent.main import create_app
from agent.roles import available_roles, load_role
from langchain_core.runnables import RunnableLambda

from experts_shared.schemas import Position

SECRET = "test-secret"
BASE = "http://agent.test"


def fake_chain_factory(rebuttal: bool):
    def _run(inputs: dict) -> Position:
        tag = "rebuttal" if rebuttal else "position"
        return Position(
            stance="mixed",
            summary=f"{inputs['role']} {tag}: {inputs['idea'][:20]} | ctx={bool(inputs['context'])}",
            reasons=["r1"],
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
