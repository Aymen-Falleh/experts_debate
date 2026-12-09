"""Langfuse integration. Tracing is optional: without keys the app runs untraced."""

import logging
from typing import Any

from experts_shared.settings import get_settings

log = logging.getLogger(__name__)


def tracing_enabled() -> bool:
    s = get_settings()
    return bool(s.langfuse_public_key and s.langfuse_secret_key)


def build_run_config(
    *,
    debate_id: str,
    run_name: str,
    tags: list[str] | None = None,
    extra: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """RunnableConfig that groups every call of a debate into one Langfuse session."""
    config: dict[str, Any] = {
        "run_name": run_name,
        "tags": tags or [],
        "metadata": {"langfuse_session_id": debate_id, "langfuse_tags": tags or []},
    }
    if tracing_enabled():
        try:
            from langfuse import Langfuse
            from langfuse.langchain import CallbackHandler

            s = get_settings()
            Langfuse(
                public_key=s.langfuse_public_key,
                secret_key=s.langfuse_secret_key,
                host=s.langfuse_host,
            )
            config["callbacks"] = [CallbackHandler()]
        except Exception:  # tracing must never break a debate
            log.warning("Langfuse init failed; continuing untraced", exc_info=True)
    if extra:
        config["metadata"].update(extra)
    return config
