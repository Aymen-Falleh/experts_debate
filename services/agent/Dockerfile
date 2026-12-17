# Build context: repo root (`docker build -f services/agent/Dockerfile .`)
FROM python:3.12-slim AS base
COPY --from=ghcr.io/astral-sh/uv:0.11 /uv /usr/local/bin/uv
WORKDIR /app
ENV UV_HTTP_RETRIES=10 UV_HTTP_TIMEOUT=60 UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy PYTHONUNBUFFERED=1

# Dependency layer: only manifests, so code edits don't bust the cache.
COPY pyproject.toml uv.lock ./
COPY shared/pyproject.toml shared/
COPY services/agent/pyproject.toml services/agent/
COPY services/voice/pyproject.toml services/voice/
RUN mkdir -p shared/src/experts_shared services/agent/src/agent services/voice/src/voice \
 && touch shared/src/experts_shared/__init__.py services/agent/src/agent/__init__.py services/voice/src/voice/__init__.py \
 && uv sync --frozen --no-dev --package experts-agent

COPY shared shared
COPY services/agent services/agent
RUN uv sync --frozen --no-dev --package experts-agent

RUN useradd -m app && chown -R app /app
USER app
ENV PATH="/app/.venv/bin:$PATH" PORT=8000
EXPOSE 8000
HEALTHCHECK --interval=60s --timeout=5s --start-period=30s --start-interval=3s CMD python -c "import urllib.request,os;urllib.request.urlopen(f'http://localhost:{os.environ[\"PORT\"]}/health')"
CMD ["sh", "-c", "uvicorn --factory agent.main:app_from_env --host 0.0.0.0 --port $PORT"]
