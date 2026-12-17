# Build context: repo root. The model files are downloaded once, pinned by checksum.
FROM python:3.12-slim AS models
ADD --checksum=sha256:c0c02b3299fd97c34ea92a98e6d41eaa1a739c8f77bf685aac34bd7b34c1132c \
  https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX-timestamped/resolve/main/onnx/model_quantized.onnx /models/kokoro.onnx
ADD --checksum=sha256:bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d \
  https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin /models/voices.bin
RUN chmod -R a+rX /models

FROM python:3.12-slim
COPY --from=ghcr.io/astral-sh/uv:0.11 /uv /usr/local/bin/uv
WORKDIR /app
ENV UV_HTTP_RETRIES=10 UV_HTTP_TIMEOUT=120 UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy PYTHONUNBUFFERED=1
COPY pyproject.toml uv.lock ./
COPY shared shared
COPY services/voice services/voice
COPY services/agent/pyproject.toml services/agent/
COPY services/moderator/pyproject.toml services/moderator/
COPY services/mcp_link_reader/pyproject.toml services/mcp_link_reader/
COPY services/mcp_websearch/pyproject.toml services/mcp_websearch/
RUN mkdir -p services/agent/src/agent services/moderator/src/app services/mcp_link_reader/src/mcp_link_reader services/mcp_websearch/src/mcp_websearch \
 && touch services/agent/src/agent/__init__.py services/moderator/src/app/__init__.py services/mcp_link_reader/src/mcp_link_reader/__init__.py services/mcp_websearch/src/mcp_websearch/__init__.py \
 && uv sync --frozen --no-dev --package experts-voice
COPY --from=models /models /models
RUN useradd -m app && mkdir /cache && chown -R app /cache
USER app
ENV PATH="/app/.venv/bin:$PATH" PORT=8000
EXPOSE 8000
HEALTHCHECK --interval=60s --timeout=5s --start-period=30s --start-interval=3s CMD python -c "import urllib.request,os;urllib.request.urlopen(f'http://localhost:{os.environ[\"PORT\"]}/health')"
CMD ["sh", "-c", "uvicorn --factory voice.server:app_from_env --host 0.0.0.0 --port $PORT"]
