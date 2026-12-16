import httpx
import pytest
from agent.main import create_app
from agent.roles import load_role
from langchain_core.runnables import RunnableLambda
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.a2a_client import A2AGateway
from app.db import Base
from app.repo import DebateRepo
from experts_shared.schemas import Position, Selection, Verdict, VerdictPoint

SECRET = "test-secret"
NAMES = ["marketing", "sales", "product", "teamlead", "engineer"]


class StubLLM:
    """Stands in for the chat model in selection + synthesis."""

    def __init__(self, selected: list[str] | None = None, fail_selection: bool = False) -> None:
        self.selected = selected or ["product", "engineer"]
        self.fail_selection = fail_selection
        self.synth_prompt = ""

    def with_structured_output(self, schema, **_kwargs):
        if schema is Selection:

            def sel(pv):
                if self.fail_selection:
                    raise RuntimeError("llm down")
                return Selection(agents=self.selected, reasoning="stub")

            return RunnableLambda(sel)

        def synth(pv):
            self.synth_prompt = pv.to_string()
            return Verdict(
                verdict="Build it",
                confidence=0.8,
                dissent_summary="none",
                points=[
                    VerdictPoint(side="pro", text="Clear demand", expert="product"),
                    VerdictPoint(side="con", text="Nobody said this", expert="sales"),
                ],
            )

        return RunnableLambda(synth)


def fake_chain_factory(rebuttal: bool):
    return RunnableLambda(
        lambda i: Position(
            stance="support",
            summary=f"{i['role']} {'rebuttal' if rebuttal else 'position'}; ctx={bool(i['context'])}",
            reasons=["r"],
            confidence=0.7,
        )
    )


class Router(httpx.AsyncBaseTransport):
    """Routes http://agent-<name>.test to that agent's in-process ASGI app; unknown/down -> error."""

    def __init__(self, down: set[str] | None = None, slow: set[str] | None = None) -> None:
        self.down = down or set()
        self.apps = {
            n: httpx.ASGITransport(
                app=create_app(
                    load_role(n), f"http://agent-{n}.test", fake_chain_factory, secret=SECRET
                )
            )
            for n in NAMES
        }

    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        name = request.url.host.removeprefix("agent-").removesuffix(".test")
        if name in self.down:
            raise httpx.ConnectError("down", request=request)
        return await self.apps[name].handle_async_request(request)


@pytest.fixture
def urls() -> dict[str, str]:
    return {n: f"http://agent-{n}.test" for n in NAMES}


@pytest.fixture
def make_gateway():
    def _make(down: set[str] | None = None) -> A2AGateway:
        http = httpx.AsyncClient(transport=Router(down), timeout=5)
        return A2AGateway(SECRET, http)

    return _make


@pytest.fixture
async def repo(tmp_path):
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path}/t.db")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    yield DebateRepo(async_sessionmaker(engine, expire_on_commit=False))
    await engine.dispose()
