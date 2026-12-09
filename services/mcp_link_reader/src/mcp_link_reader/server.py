import os

from mcp.server.fastmcp import FastMCP
from mcp.server.transport_security import TransportSecuritySettings
from starlette.responses import JSONResponse
from starlette.routing import Route

from experts_shared.auth import InternalSecretMiddleware
from mcp_link_reader.reader import fetch_text
from mcp_link_reader.ssrf import UnsafeURLError


def build_mcp() -> FastMCP:
    # A FastMCP instance's session manager can only run once, so build one per app.
    mcp = FastMCP(
        "link-reader",
        # Reachable by service name inside the compose network; auth is the shared secret.
        transport_security=TransportSecuritySettings(enable_dns_rebinding_protection=False),
        stateless_http=True,
    )

    @mcp.tool()
    async def read_url(url: str) -> str:
        """Fetch a public web page and return its main text (truncated to ~2000 tokens)."""
        try:
            text = await fetch_text(url)
            # an empty result becomes an empty tool message, which LLM APIs reject (HTTP 400)
            return text.strip() or "No readable text could be extracted from this page."
        except UnsafeURLError as exc:
            return f"ERROR: URL rejected ({exc})"
        except Exception as exc:
            return f"ERROR: could not read URL ({type(exc).__name__})"

    return mcp


def create_app():
    app = build_mcp().streamable_http_app()
    app.router.routes.append(Route("/health", lambda _: JSONResponse({"status": "ok"})))
    app.add_middleware(
        InternalSecretMiddleware, secret=os.environ.get("INTERNAL_SHARED_SECRET", "change-me")
    )
    return app


def app_from_env():
    return create_app()
