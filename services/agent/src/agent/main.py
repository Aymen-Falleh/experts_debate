import hmac
import os

from a2a.server.request_handlers import DefaultRequestHandler
from a2a.server.routes import create_agent_card_routes, create_jsonrpc_routes
from a2a.server.tasks import InMemoryTaskStore
from starlette.applications import Starlette
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.routing import Route

from agent.card import build_agent_card
from agent.executor import ChainFactory, ExpertExecutor
from agent.roles import Role, load_role
from experts_shared.llm import get_chat_model
from experts_shared.position_chain import build_position_chain
from experts_shared.settings import get_settings

PUBLIC_PATHS = {"/health"}


class InternalSecretMiddleware(BaseHTTPMiddleware):
    """Service-to-service auth: every request must carry X-Internal-Secret."""

    def __init__(self, app, secret: str) -> None:
        super().__init__(app)
        self.secret = secret

    async def dispatch(self, request: Request, call_next):
        if request.url.path not in PUBLIC_PATHS:
            given = request.headers.get("x-internal-secret", "")
            if not hmac.compare_digest(given, self.secret):
                return JSONResponse({"error": "unauthorized"}, status_code=401)
        return await call_next(request)


def create_app(
    role: Role,
    public_url: str,
    chain_factory: ChainFactory | None = None,
    secret: str | None = None,
) -> Starlette:
    if chain_factory is None:
        llm = get_chat_model(agent=True)

        def chain_factory(rebuttal: bool):
            return build_position_chain(llm, rebuttal=rebuttal)

    card = build_agent_card(role, public_url)
    handler = DefaultRequestHandler(
        agent_executor=ExpertExecutor(role, chain_factory),
        task_store=InMemoryTaskStore(),
        agent_card=card,
    )

    async def health(_: Request) -> JSONResponse:
        return JSONResponse({"status": "ok", "role": role.id})

    routes = [
        Route("/health", health),
        *create_agent_card_routes(card),
        *create_jsonrpc_routes(handler, rpc_url="/"),
    ]
    app = Starlette(routes=routes)
    app.add_middleware(
        InternalSecretMiddleware, secret=secret or get_settings().internal_shared_secret
    )
    return app


def app_from_env() -> Starlette:
    role = load_role(os.environ["AGENT_ROLE"])
    port = os.environ.get("PORT", "8000")
    public_url = os.environ.get("AGENT_PUBLIC_URL", f"http://localhost:{port}")
    return create_app(role, public_url)
