"""Single place where chat models are built, so provider/model changes are one-line env edits."""

from typing import cast

import groq
from langchain.chat_models import init_chat_model
from langchain_core.language_models import BaseChatModel

from experts_shared.settings import get_settings


def get_chat_model(
    *, temperature: float = 0.4, model: str | None = None, agent: bool = False
) -> BaseChatModel:
    """The configured model, failing over on rate limits: second key first (same quality), then
    the fallback model, whose free daily quota is separate. If all of them are limited, it is
    usually the per-minute limit, so go back to the first model and wait for it (the client
    honours Groq's retry-after of a few seconds). Errors other than rate limits surface."""
    s = get_settings()
    first = model or (s.llm_agent_model if agent else s.llm_model)
    models = [first] + [m for m in [s.llm_fallback_model] if m and m != first]
    keys = [s.groq_api_key] + [k for k in [s.groq_api_key_fallback] if k]
    waiting = [(first, k, s.llm_max_retries) for k in keys]
    immediate = [(m, k, 0) for m in models for k in keys]
    options = waiting if len(immediate) == 1 else immediate + waiting
    built = [_build(m, k, temperature, retries) for m, k, retries in options]
    if len(built) == 1:
        return built[0]
    # Typed as BaseChatModel for callers: RunnableWithFallbacks proxies the chat-model methods
    # (with_structured_output, bind_tools), so the result is used like a normal model.
    return cast(
        BaseChatModel,
        built[0].with_fallbacks(built[1:], exceptions_to_handle=(groq.RateLimitError,)),
    )


def _build(model: str, api_key: str, temperature: float, max_retries: int) -> BaseChatModel:
    s = get_settings()
    # init_chat_model keeps us provider-agnostic: "groq:<id>" today, anything else tomorrow.
    return init_chat_model(
        f"groq:{model}",
        temperature=temperature,
        api_key=api_key or None,
        timeout=s.llm_timeout_seconds,
        reasoning_effort=s.llm_reasoning_effort,
        max_retries=max_retries,
    )
