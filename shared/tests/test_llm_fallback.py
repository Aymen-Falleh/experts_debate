import groq
import httpx
from langchain_core.language_models.fake_chat_models import GenericFakeChatModel
from langchain_core.messages import AIMessage

from experts_shared import llm, settings


def _rate_limit() -> groq.RateLimitError:
    req = httpx.Request("POST", "https://api.groq.com")
    return groq.RateLimitError("429", response=httpx.Response(429, request=req), body=None)


class Limited(GenericFakeChatModel):
    def _generate(self, *a, **k):
        raise _rate_limit()


class Broken(GenericFakeChatModel):
    def _generate(self, *a, **k):
        raise ValueError("not a rate limit")


def _install(monkeypatch, primary, secondary):
    built = iter([primary, secondary])
    monkeypatch.setattr(llm, "_build", lambda *a, **k: next(built))
    monkeypatch.setenv("GROQ_API_KEY_FALLBACK", "fallback-key")
    settings.get_settings.cache_clear()


def test_rate_limit_fails_over_to_second_key(monkeypatch) -> None:
    ok = GenericFakeChatModel(messages=iter([AIMessage(content="from fallback")]))
    _install(monkeypatch, Limited(messages=iter([])), ok)
    assert llm.get_chat_model().invoke("hi").content == "from fallback"


def test_non_rate_limit_errors_are_not_masked(monkeypatch) -> None:
    ok = GenericFakeChatModel(messages=iter([AIMessage(content="x")]))
    _install(monkeypatch, Broken(messages=iter([])), ok)
    try:
        llm.get_chat_model().invoke("hi")
    except ValueError:
        return
    raise AssertionError("ValueError should propagate")


def test_no_fallback_key_returns_plain_model(monkeypatch) -> None:
    monkeypatch.setattr(llm, "_build", lambda *a, **k: GenericFakeChatModel(messages=iter([])))
    monkeypatch.setenv("GROQ_API_KEY_FALLBACK", "")
    settings.get_settings.cache_clear()
    assert not hasattr(llm.get_chat_model(), "fallbacks")
