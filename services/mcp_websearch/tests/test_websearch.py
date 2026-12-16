from mcp_websearch.search import SearchService


def make_backend(calls: list):
    def backend(query: str, n: int):
        calls.append(query)
        return [{"title": "T", "href": "https://a.example", "body": "snippet"}]

    return backend


async def test_maps_results_and_caches_identical_queries() -> None:
    calls: list = []
    svc = SearchService(backend=make_backend(calls))
    first = await svc.search("Dog Walking Market")
    second = await svc.search("  dog walking market ")
    assert first == [{"title": "T", "url": "https://a.example", "snippet": "snippet"}]
    assert second == first
    assert len(calls) == 1


async def test_backend_failure_degrades_to_empty() -> None:
    def broken(q, n):
        raise RuntimeError("ratelimited")

    assert await SearchService(backend=broken).search("x") == []


async def test_failures_are_not_cached() -> None:
    state = {"fail": True}

    def flaky(q, n):
        if state["fail"]:
            raise RuntimeError("x")
        return [{"title": "ok", "href": "u", "body": "b"}]

    svc = SearchService(backend=flaky)
    assert await svc.search("q") == []
    state["fail"] = False
    assert len(await svc.search("q")) == 1


async def test_redirect_paths_are_not_returned_as_links() -> None:
    svc = SearchService(backend=lambda q, n: [{"title": "T", "href": "/go/v1/abc", "body": "b"}])
    assert await svc.search("q") == [{"title": "T", "url": "", "snippet": "b"}]


async def test_search_retries_another_engine_for_real_links(monkeypatch) -> None:
    import ddgs

    class Fake:
        def text(self, query, max_results, backend):
            href = "/go/v1/abc" if backend == "auto" else "https://real.test"
            return [{"title": backend, "href": href, "body": ""}]

    monkeypatch.setattr(ddgs, "DDGS", Fake)
    assert [r["url"] for r in await SearchService().search("q")] == ["https://real.test"]


async def test_tool_never_returns_an_empty_result() -> None:
    """Groq rejects empty tool messages, which made experts lose their research."""
    from mcp_websearch.server import build_mcp

    mcp = build_mcp(SearchService(backend=lambda q, n: []))
    assert "No results found" in str(await mcp.call_tool("search", {"query": "q"}))
