"""A2A gateway: live Agent Card discovery + one-shot task calls to specialists."""

import json
from dataclasses import dataclass
from typing import Any, Protocol

import httpx
from a2a.client import A2ACardResolver, ClientConfig, create_client
from a2a.helpers import get_data_parts, new_text_message
from a2a.types import Role, SendMessageRequest


@dataclass(frozen=True)
class CardInfo:
    name: str
    url: str
    skills: list[str]  # "name: description" lines, pulled live from the card

    def describe(self) -> str:
        return "; ".join(self.skills)


class QuotaExhaustedError(Exception):
    """The agent is fine, but every model it can use is out of quota."""


class AgentGateway(Protocol):
    async def fetch_card(self, url: str) -> CardInfo: ...
    async def ask(self, url: str, payload: dict[str, Any]) -> dict[str, Any]: ...


class A2AGateway:
    """Real implementation. `http` can be injected (tests route it to in-process ASGI apps)."""

    def __init__(self, secret: str, http: httpx.AsyncClient | None = None) -> None:
        self._http = http or httpx.AsyncClient(timeout=60)
        self._http.headers["x-internal-secret"] = secret

    async def fetch_card(self, url: str) -> CardInfo:
        card = await A2ACardResolver(self._http, url).get_agent_card()
        return CardInfo(
            name=card.name,
            url=url,
            skills=[f"{s.name}: {s.description}" for s in card.skills],
        )

    async def ask(self, url: str, payload: dict[str, Any]) -> dict[str, Any]:
        client = await create_client(
            url, client_config=ClientConfig(httpx_client=self._http, streaming=False)
        )
        req = SendMessageRequest(message=new_text_message(json.dumps(payload), role=Role.ROLE_USER))
        async for resp in client.send_message(req):
            if resp.HasField("message"):
                data = get_data_parts(resp.message.parts)
                if data:
                    answer = dict(data[0])
                    if answer.get("error") == "quota":
                        raise QuotaExhaustedError(url)
                    return answer
        raise RuntimeError("agent returned no structured data")
