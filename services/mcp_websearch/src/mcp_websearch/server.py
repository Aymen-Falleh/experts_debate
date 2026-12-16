import os

from mcp.server.fastmcp import FastMCP
from mcp.server.transport_security import TransportSecuritySettings
from starlette.responses import JSONResponse
from starlette.routing import Route

from experts_shared.auth import InternalSecretMiddleware
from mcp_websearch.search import SearchService

NO_RESULTS = {"title": "No results found", "url": "", "snippet": ""}


def build_mcp(service: SearchService | None = None) -> FastMCP:
    service = service or SearchService()
    mcp = FastMCP(
        "websearch",
        transport_security=TransportSecuritySettings(enable_dns_rebinding_protection=False),
        stateless_http=True,
    )

    @mcp.tool()
    async def search(query: str) -> list[dict[str, str]]:
        """Search the web. Returns up to 5 results as {title, url, snippet}."""
        # An empty list becomes an empty tool message, which Groq rejects (HTTP 400).
        return await service.search(query) or [NO_RESULTS]

    return mcp


def create_app(service: SearchService | None = None):
    app = build_mcp(service).streamable_http_app()
    app.router.routes.append(Route("/health", lambda _: JSONResponse({"status": "ok"})))
    app.add_middleware(
        InternalSecretMiddleware, secret=os.environ.get("INTERNAL_SHARED_SECRET", "change-me")
    )
    return app


def app_from_env():
    return create_app()
