import pytest

from experts_shared import settings


@pytest.fixture(autouse=True)
def _no_tracing_in_tests(monkeypatch):
    """Tests must never export traces or call real APIs unless marked live."""
    monkeypatch.setenv("LANGFUSE_PUBLIC_KEY", "")
    monkeypatch.setenv("LANGFUSE_SECRET_KEY", "")
    monkeypatch.setenv("GEMINI_API_KEY", "")
    settings.get_settings.cache_clear()
    yield
    settings.get_settings.cache_clear()
