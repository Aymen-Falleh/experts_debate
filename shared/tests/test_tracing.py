from experts_shared import tracing


def test_config_groups_by_session_without_keys() -> None:
    cfg = tracing.build_run_config(debate_id="d1", run_name="x", tags=["marketing"])
    assert cfg["metadata"]["langfuse_session_id"] == "d1"
    assert "callbacks" not in cfg
