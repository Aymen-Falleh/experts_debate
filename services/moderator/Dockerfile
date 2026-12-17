# Build context: repo root. Runs migrations, then the API.
FROM python:3.12-slim
COPY --from=ghcr.io/astral-sh/uv:0.11 /uv /usr/local/bin/uv
WORKDIR /app
ENV UV_HTTP_RETRIES=10 UV_HTTP_TIMEOUT=60 UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy PYTHONUNBUFFERED=1
COPY pyproject.toml uv.lock ./
COPY shared shared
COPY services/moderator services/moderator
COPY services/agent/pyproject.toml services/agent/
COPY services/mcp_link_reader/pyproject.toml services/mcp_link_reader/
COPY services/mcp_websearch/pyproject.toml services/mcp_websearch/
COPY services/voice/pyproject.toml services/voice/
RUN mkdir -p services/agent/src/agent services/mcp_link_reader/src/mcp_link_reader services/mcp_websearch/src/mcp_websearch services/voice/src/voice \
 && touch services/agent/src/agent/__init__.py services/mcp_link_reader/src/mcp_link_reader/__init__.py services/mcp_websearch/src/mcp_websearch/__init__.py services/voice/src/voice/__init__.py \
 && uv sync --frozen --no-dev --package experts-moderator
RUN useradd -m app && chown -R app /app
USER app
ENV PATH="/app/.venv/bin:$PATH" PORT=8000
EXPOSE 8000
HEALTHCHECK --interval=60s --timeout=5s --start-period=30s --start-interval=3s CMD python -c "import urllib.request,os;urllib.request.urlopen(f'http://localhost:{os.environ[\"PORT\"]}/health')"
CMD ["sh", "-c", "alembic -c services/moderator/alembic.ini upgrade head && uvicorn --factory app.main:app_from_env --host 0.0.0.0 --port $PORT"]
