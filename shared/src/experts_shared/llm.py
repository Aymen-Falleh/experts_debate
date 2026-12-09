"""Single place where chat models are built, so provider/model changes are one-line env edits."""

from typing import cast

import groq
from langchain.chat_models import init_chat_model
from langchain_core.language_models import BaseChatModel

from experts_shared.settings import get_settings


def get_chat_model(
    *, temperature: float = 0.4, model: str | None = None, agent: bool = False
) -> BaseChatModel:
    s = get_settings()
    primary = _build(s.groq_api_key, temperature, model, agent)
    if not s.groq_api_key_fallback:
        return primary
    # Rate-limit failover only (other errors should surface). with_fallbacks proxies
    # with_structured_output/bind_tools so callers can use the result like a normal model.
    # Typed as BaseChatModel for callers; RunnableWithFallbacks proxies the chat-model methods.
    return cast(
        BaseChatModel,
        primary.with_fallbacks(
            [_build(s.groq_api_key_fallback, temperature, model, agent)],
            exceptions_to_handle=(groq.RateLimitError,),
        ),
    )


def _build(api_key: str, temperature: float, model: str | None, agent: bool) -> BaseChatModel:
    s = get_settings()
    # init_chat_model keeps us provider-agnostic: "groq:<id>" today, anything else tomorrow.
    return init_chat_model(
        model or f"groq:{s.llm_agent_model if agent else s.llm_model}",
        temperature=temperature,
        api_key=api_key or None,
        timeout=s.llm_timeout_seconds,
        reasoning_effort=s.llm_reasoning_effort,
        max_retries=s.llm_max_retries,  # exponential backoff on 429s from the free tier
    )
