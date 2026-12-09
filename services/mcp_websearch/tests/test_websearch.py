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
