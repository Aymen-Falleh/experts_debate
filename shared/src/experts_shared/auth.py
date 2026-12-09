"""Service-to-service auth: every request must carry X-Internal-Secret (except health checks)."""

import hmac

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse

PUBLIC_PATHS = {"/health"}


class InternalSecretMiddleware(BaseHTTPMiddleware):
    def __init__(self, app, secret: str) -> None:
        super().__init__(app)
        self.secret = secret

    async def dispatch(self, request: Request, call_next):
        if request.url.path not in PUBLIC_PATHS:
            given = request.headers.get("x-internal-secret", "")
            if not hmac.compare_digest(given, self.secret):
                return JSONResponse({"error": "unauthorized"}, status_code=401)
        return await call_next(request)
