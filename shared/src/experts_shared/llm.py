"""Single place where chat models are built, so provider/model changes are one-line env edits."""

from typing import Any, cast

import groq
from langchain.chat_models import init_chat_model
from langchain_core.callbacks import BaseCallbackHandler
from langchain_core.exceptions import ModelRateLimitError
from langchain_core.language_models import BaseChatModel
from langchain_core.outputs import LLMResult

from experts_shared.settings import get_settings

# Raised by Groq and Gemini respectively when a quota or rate limit is hit.
QUOTA_ERRORS = (groq.RateLimitError, ModelRateLimitError)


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
    """The configured model, failing over on rate limits only, in this order:
    1. every Groq key on the main model, then on the smaller fallback model (separate quota)
    2. the main model again, waiting a few seconds in case it was only the per-minute limit
    3. Gemini, if configured. It comes last so ideas leave Groq only when Groq is really out."""
    s = get_settings()
    first = model or (s.llm_agent_model if agent else s.llm_model)
    models = [first] + [m for m in [s.llm_fallback_model] if m and m != first]
    keys = [s.groq_api_key] + [k for k in [s.groq_api_key_fallback] if k]
    use_gemini = bool(s.gemini_api_key and s.llm_gemini_model)
    # With Gemini behind it, one wait is enough: more would eat the agent's time budget.
    waiting = [(first, k, 1 if use_gemini else s.llm_max_retries) for k in keys]
    immediate = [(m, k, 0) for m in models for k in keys]
    options = waiting if len(immediate) == 1 else immediate + waiting
    built = [_build(m, k, temperature, retries) for m, k, retries in options]
    if use_gemini:
        built.append(_build_gemini(s.llm_gemini_model, s.gemini_api_key))
    if len(built) == 1:
        return built[0]
    # Typed as BaseChatModel for callers: RunnableWithFallbacks proxies the chat-model methods
    # (with_structured_output, bind_tools), so the result is used like a normal model.
    return cast(
        BaseChatModel,
        built[0].with_fallbacks(built[1:], exceptions_to_handle=QUOTA_ERRORS),
    )


def _build_gemini(model: str, api_key: str) -> BaseChatModel:
    # No temperature: current Gemini models ignore it and warn.
    return init_chat_model(
        f"google_genai:{model}",
        api_key=api_key,
        timeout=get_settings().llm_timeout_seconds,
        max_retries=3,  # its free tier is often briefly overloaded (503)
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
