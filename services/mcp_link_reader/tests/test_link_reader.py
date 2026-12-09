import httpx
import pytest
from mcp_link_reader.reader import MAX_CHARS, fetch_text
from mcp_link_reader.ssrf import UnsafeURLError, validate_url


def resolver_for(ip: str):
    return lambda host: [ip]


@pytest.mark.parametrize(
    "url",
    [
        "file:///etc/passwd",
        "ftp://example.com/x",
        "gopher://example.com",
        "http://user:pw@example.com/",
        "http:///nohost",
    ],
)
def test_rejects_bad_schemes_and_shapes(url) -> None:
    with pytest.raises(UnsafeURLError):
        validate_url(url, resolver=resolver_for("93.184.216.34"))


@pytest.mark.parametrize(
    "ip",
    [
        "127.0.0.1",
        "10.0.0.5",
        "192.168.1.1",
        "172.16.0.9",
        "169.254.169.254",
        "0.0.0.0",  # noqa: S104
        "::1",
        "fe80::1",
    ],
)
def test_rejects_private_and_metadata_addresses(ip) -> None:
    with pytest.raises(UnsafeURLError):
        validate_url("http://evil.example/", resolver=resolver_for(ip))


def test_rejects_if_any_resolved_ip_is_private() -> None:
    # DNS answer mixing public + private (rebinding-style) must be refused
    with pytest.raises(UnsafeURLError):
        validate_url("http://x.example/", resolver=lambda h: ["93.184.216.34", "10.0.0.1"])


def test_allows_public_address() -> None:
    assert validate_url("https://example.com/a", resolver=resolver_for("93.184.216.34"))


def public(url: str) -> str:
    return validate_url(url, resolver=resolver_for("93.184.216.34"))


async def test_extracts_and_truncates() -> None:
    para = "<p>" + ("Useful sentence about dog walking marketplaces. " * 600) + "</p>"
    html = f"<html><body><article><h1>T</h1>{para}</article></body></html>"
    transport = httpx.MockTransport(lambda r: httpx.Response(200, text=html))
    async with httpx.AsyncClient(transport=transport) as c:
        text = await fetch_text("https://example.com/", client=c, validate=public)
    assert 0 < len(text) <= MAX_CHARS


async def test_redirect_to_private_host_is_blocked() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(302, headers={"location": "http://169.254.169.254/latest/meta-data"})

    def validate(url: str) -> str:
        host_ip = "169.254.169.254" if "169.254" in url else "93.184.216.34"
        return validate_url(url, resolver=lambda h: [host_ip])

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as c:
        with pytest.raises(UnsafeURLError):
            await fetch_text("https://example.com/", client=c, validate=validate)


async def test_redirect_loop_is_capped() -> None:
    transport = httpx.MockTransport(
        lambda r: httpx.Response(302, headers={"location": "https://example.com/again"})
    )
    async with httpx.AsyncClient(transport=transport) as c:
        with pytest.raises(UnsafeURLError, match="too many redirects"):
            await fetch_text("https://example.com/", client=c, validate=public)
