"""Single place where chat models are built, so provider/model changes are one-line env edits."""

from typing import Any, cast

import groq
from langchain.chat_models import init_chat_model
from langchain_core.callbacks import BaseCallbackHandler
from langchain_core.exceptions import (
    ModelAPIError,
    ModelConnectionError,
    ModelRateLimitError,
    ModelTimeoutError,
)
from langchain_core.language_models import BaseChatModel
from langchain_core.outputs import LLMResult

from experts_shared.settings import get_settings

# Raised by Groq and Gemini respectively when a quota or rate limit is hit.
QUOTA_ERRORS = (groq.RateLimitError, ModelRateLimitError)
# Also worth trying the next model for: the provider is down, overloaded or unreachable.
FAILOVER_ERRORS = (
    *QUOTA_ERRORS,
    groq.InternalServerError,
    groq.APIConnectionError,
    ModelAPIError,
    ModelConnectionError,
    ModelTimeoutError,
)


class ModelRecorder(BaseCallbackHandler):
    """Remembers which model produced the last answer, so fallbacks can be shown to the user."""

    def __init__(self) -> None:
        self.model: str | None = None

    def on_llm_end(self, response: LLMResult, **_: Any) -> None:
        message = getattr(response.generations[0][0], "message", None)
        self.model = getattr(message, "response_metadata", {}).get("model_name") or self.model


def get_chat_model(
    *, temperature: float = 0.4, model: str | None = None, agent: bool = False
) -> BaseChatModel:
    """The configured model, failing over on quota limits and outages only, in this order:
    1. every Groq key on the main model
    2. Gemini (each key), if configured: ideas go to Google only once Groq's main model is out
    3. the smaller Groq model, whose quota is separate but whose answers are clearly weaker
    4. the main model again, waiting a few seconds in case it was only the per-minute limit"""
    s = get_settings()
    main = model or (s.llm_agent_model if agent else s.llm_model)
    small = s.llm_fallback_model if s.llm_fallback_model != main else ""
    keys = [k for k in (s.groq_api_key, s.groq_api_key_fallback) if k] or [""]
    gemini_keys = [k for k in (s.gemini_api_key, s.gemini_api_key_fallback) if k]
    if not s.llm_gemini_model:
        gemini_keys = []
    # With Gemini in the chain, one wait is enough: more would eat the agent's time budget.
    patience = 1 if gemini_keys else s.llm_max_retries
    built: list[BaseChatModel] = []
    if len(keys) > 1 or small or gemini_keys:  # alone, the waiting model below is all there is
        built += [_build(main, k, temperature, 0) for k in keys]
    built += [_build_gemini(s.llm_gemini_model, k) for k in gemini_keys]
    built += [_build(small, k, temperature, 0) for k in keys if small]
    built += [_build(main, k, temperature, patience) for k in keys]
    if len(built) == 1:
        return built[0]
    # Typed as BaseChatModel for callers: RunnableWithFallbacks proxies the chat-model methods
    # (with_structured_output, bind_tools), so the result is used like a normal model.
    return cast(
        BaseChatModel,
        built[0].with_fallbacks(built[1:], exceptions_to_handle=FAILOVER_ERRORS),
    )


def _build_gemini(model: str, api_key: str) -> BaseChatModel:
    # No temperature: current Gemini models ignore it and warn.
    return init_chat_model(
        f"google_genai:{model}",
        api_key=api_key,
        timeout=get_settings().llm_timeout_seconds,
        max_retries=2,  # its free tier is often briefly overloaded (503)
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
