from urllib.parse import urljoin

import httpx
import trafilatura

from mcp_link_reader.ssrf import UnsafeURLError, validate_url

MAX_BYTES = 2_000_000
MAX_CHARS = 8_000  # ~2000 tokens
MAX_REDIRECTS = 3


async def fetch_text(url: str, *, client: httpx.AsyncClient | None = None, validate=validate_url):
    """Fetch a page and return clean, truncated text. Every redirect hop is re-validated."""
    own = client is None
    client = client or httpx.AsyncClient(timeout=10, follow_redirects=False)
    try:
        current = validate(url)
        for _ in range(MAX_REDIRECTS + 1):
            async with client.stream(
                "GET", current, headers={"User-Agent": "experts-debate/0.1"}
            ) as r:
                if r.is_redirect:
                    current = validate(urljoin(current, r.headers["location"]))
                    continue
                r.raise_for_status()
                body = b""
                async for chunk in r.aiter_bytes():
                    body += chunk
                    if len(body) > MAX_BYTES:
                        break
                html = body.decode(r.encoding or "utf-8", errors="replace")
                text = trafilatura.extract(html) or ""
                return text[:MAX_CHARS]
        raise UnsafeURLError("too many redirects")
    finally:
        if own:
            await client.aclose()
