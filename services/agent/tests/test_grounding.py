import json

import pytest
from agent import grounding
from agent.grounding import McpGrounder, best_passages, parse_hits
from agent.roles import load_role
from langchain_core.runnables import RunnableLambda

from experts_shared.schemas import Queries

ROLE = load_role("sales")


class Tool:
    def __init__(self, name, answer) -> None:
        self.name, self.answer, self.calls = name, answer, []

    async def ainvoke(self, args):
        self.calls.append(next(iter(args.values())))
        return [{"type": "text", "text": self.answer(self.calls[-1])}]


class PlanLLM:
    def __init__(self, fail: bool = False) -> None:
        self.fail = fail

    def with_structured_output(self, _schema, **_kw):
        def plan(_):
            if self.fail:
                raise RuntimeError("no plan")
            return Queries(queries=["lamp price", "lamp complaints"])

        return RunnableLambda(plan)


def hit(url, snippet="snippet"):
    return {"title": url, "url": url, "snippet": snippet}


def install(monkeypatch, *tools):
    class Client:
        def __init__(self, _connections) -> None: ...

        async def get_tools(self):
            return list(tools)

    monkeypatch.setattr(grounding, "MultiServerMCPClient", Client)


async def gather(llm=None, links=()):
    g = McpGrounder(llm or PlanLLM(), {})
    return await g.gather(role=ROLE, idea="A cactus lamp", links=list(links), debate_id="d")


async def test_unreachable_tools_degrade_to_no_research() -> None:
    g = McpGrounder(
        PlanLLM(), {"x": {"transport": "streamable_http", "url": "http://127.0.0.1:1/mcp"}}
    )
    assert await g.gather(role=ROLE, idea="i", links=[], debate_id="d") == []


async def test_best_pages_are_opened_and_the_rest_kept_as_snippets(monkeypatch) -> None:
    def results(q):
        site = "a" if "price" in q else "b"
        return json.dumps([hit(f"https://{site}.test/1"), hit(f"https://{site}.test/2")])

    page = "Cookies help us deliver our services to every visitor.\nA lamp sells for a price of 25 euros in most shops."
    search, read = Tool("search", results), Tool("read_url", lambda _: page)
    install(monkeypatch, search, read)
    used = await gather(links=["https://mine.test"])
    assert search.calls == ["lamp price", "lamp complaints"]
    assert used[0]["sources"][0]["url"] == "https://mine.test"  # the user's own link comes first
    web = used[1]["sources"]
    assert [s["url"][8:] for s in web] == ["a.test/1", "b.test/1", "a.test/2", "b.test/2"]
    assert "25 euros" in web[0]["text"] and web[2]["text"] == "snippet"


async def test_unreadable_pages_keep_their_snippet(monkeypatch) -> None:
    install(
        monkeypatch,
        Tool("search", lambda _: json.dumps([hit("https://a.test", "from search")])),
        Tool("read_url", lambda _: "ERROR: could not read URL"),
    )
    used = await gather(links=["https://broken.test"])
    assert [s["text"] for s in used[0]["sources"]] == ["from search"]


async def test_without_a_plan_it_searches_for_the_idea(monkeypatch) -> None:
    search = Tool("search", lambda _: "[]")
    install(monkeypatch, search)
    assert await gather(PlanLLM(fail=True)) == []
    assert search.calls == ["A cactus lamp"]


def test_only_web_links_count_as_hits() -> None:
    blocks = [
        {"type": "text", "text": json.dumps(hit(u))} for u in ("https://a.test", "javascript:x")
    ]
    assert [h["url"] for h in parse_hits([*blocks, {"type": "text", "text": "oops"}])] == [
        "https://a.test"
    ]


@pytest.mark.parametrize("limit", [60, 200])
def test_passages_stay_short_and_relevant(limit) -> None:
    page = "\n".join(["Nothing of interest is written in this long paragraph."] * 9)
    page += "\nSubscription price starts at 12 dollars for small teams."
    out = best_passages(page, "subscription price", limit)
    assert "12 dollars" in out and len(out) <= limit + 60
