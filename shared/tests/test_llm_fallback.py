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
    built = iter([primary, secondary, primary, secondary])
    monkeypatch.setattr(llm, "_build", lambda *a, **k: next(built))
    monkeypatch.setenv("GROQ_API_KEY", "key")
    monkeypatch.setenv("GROQ_API_KEY_FALLBACK", "fallback-key")
    monkeypatch.setenv("LLM_GEMINI_MODEL", "")
    monkeypatch.setenv("LLM_FALLBACK_MODEL", "")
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
    monkeypatch.setenv("LLM_FALLBACK_MODEL", "")
    monkeypatch.setenv("LLM_GEMINI_MODEL", "")
    settings.get_settings.cache_clear()
    assert not hasattr(llm.get_chat_model(), "fallbacks")


def test_failover_order_is_keys_then_smaller_model_then_waiting(monkeypatch) -> None:
    built = []

    def record(model, key, _temperature, max_retries):
        built.append((model, key, max_retries))
        return GenericFakeChatModel(messages=iter([]))

    monkeypatch.setattr(llm, "_build", record)
    for k, v in {
        "GROQ_API_KEY": "k1",
        "GROQ_API_KEY_FALLBACK": "k2",
        "LLM_AGENT_MODEL": "big",
        "LLM_FALLBACK_MODEL": "small",
        "LLM_GEMINI_MODEL": "",
        "LLM_MAX_RETRIES": "4",
    }.items():
        monkeypatch.setenv(k, v)
    settings.get_settings.cache_clear()
    llm.get_chat_model(agent=True)
    assert built == [
        ("big", "k1", 0),
        ("big", "k2", 0),
        ("small", "k1", 0),
        ("small", "k2", 0),
        ("big", "k1", 4),  # everything is limited: wait for the per-minute window
        ("big", "k2", 4),
    ]


def test_gemini_comes_after_the_main_model_and_before_the_weaker_one(monkeypatch) -> None:
    built = []

    def record(model, key, *rest):
        built.append((model, key))
        return GenericFakeChatModel(messages=iter([]))

    monkeypatch.setattr(llm, "_build", record)
    monkeypatch.setattr(llm, "_build_gemini", record)
    for k, v in {
        "GROQ_API_KEY": "k1",
        "GROQ_API_KEY_FALLBACK": "",
        "LLM_AGENT_MODEL": "big",
        "LLM_FALLBACK_MODEL": "small",
        "GEMINI_API_KEY": "g",
        "GEMINI_API_KEY_FALLBACK": "g2",
        "LLM_GEMINI_MODEL": "gem",
    }.items():
        monkeypatch.setenv(k, v)
    settings.get_settings.cache_clear()
    llm.get_chat_model(agent=True)
    assert built == [("big", "k1"), ("gem", "g"), ("gem", "g2"), ("small", "k1"), ("big", "k1")]

    built.clear()
    monkeypatch.setenv("LLM_GEMINI_MODEL", "")  # switched off
    settings.get_settings.cache_clear()
    llm.get_chat_model(agent=True)
    assert ("gem", "g") not in built


def test_recorder_names_the_model_that_answered(monkeypatch) -> None:
    ok = GenericFakeChatModel(
        messages=iter([AIMessage(content="x", response_metadata={"model_name": "gemini-x"})])
    )
    _install(monkeypatch, Limited(messages=iter([])), ok)
    recorder = llm.ModelRecorder()
    llm.get_chat_model().invoke("hi", {"callbacks": [recorder]})
    assert recorder.model == "gemini-x"


def test_an_overloaded_provider_is_skipped(monkeypatch) -> None:
    from langchain_core.exceptions import ModelAPIError

    class Overloaded(GenericFakeChatModel):
        def _generate(self, *a, **k):
            raise ModelAPIError("503")

    ok = GenericFakeChatModel(messages=iter([AIMessage(content="next")]))
    _install(monkeypatch, Overloaded(messages=iter([])), ok)
    assert llm.get_chat_model().invoke("hi").content == "next"
