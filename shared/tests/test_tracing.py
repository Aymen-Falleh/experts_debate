from experts_shared import settings, tracing


def test_config_groups_by_session_without_keys(monkeypatch) -> None:
    monkeypatch.setenv("LANGFUSE_PUBLIC_KEY", "")
    settings.get_settings.cache_clear()
    cfg = tracing.build_run_config(debate_id="d1", run_name="x", tags=["marketing"])
    assert cfg["metadata"]["langfuse_session_id"] == "d1"
    assert "callbacks" not in cfg
