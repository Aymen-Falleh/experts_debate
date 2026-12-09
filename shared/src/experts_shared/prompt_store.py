"""Prompt management: Langfuse is the editable source of truth, code holds the fallback.

Prompts are stored in Langfuse as text with {single_brace} variables (rendered by LangChain,
not Langfuse's {{}} compile). If Langfuse is unreachable or unconfigured the in-code default is
used, so the app never depends on the observability stack to run."""

import logging

from experts_shared.settings import get_settings
from experts_shared.tracing import get_langfuse

log = logging.getLogger(__name__)

LABEL = "production"


def get_prompt_text(name: str, default: str) -> str:
    client = get_langfuse()
    if client is None:
        return default
    try:
        p = client.get_prompt(
            name, label=LABEL, fallback=default, fetch_timeout_seconds=2, max_retries=0
        )
        return p.prompt if isinstance(p.prompt, str) else default
    except Exception:
        log.warning("prompt %s: Langfuse lookup failed, using local default", name, exc_info=True)
        return default


def sync_prompts(prompts: dict[str, str]) -> list[str]:
    """Push local defaults to Langfuse as new versions labelled production (idempotent-ish:
    Langfuse only creates a version when the text changed)."""
    client = get_langfuse()
    if client is None:
        raise RuntimeError(f"Langfuse not configured (host={get_settings().langfuse_host})")
    done = []
    for name, text in prompts.items():
        client.create_prompt(name=name, prompt=text, labels=[LABEL], type="text")
        done.append(name)
    return done
