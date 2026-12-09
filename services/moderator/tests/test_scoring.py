from app.scoring import compute_scores


def res(round_, words, ok=True, grounded=False):
    return {
        "agent": "a",
        "round": round_,
        "availability": "ok" if ok else "unavailable",
        "position": {"summary": " ".join(["w"] * words)} if ok else None,
        "grounding_used": [{"tool": "search"}] if grounded else [],
    }


def test_scores_cover_length_availability_grounding() -> None:
    results = [res(1, 100, grounded=True), res(1, 400), res(2, 70), res(2, 0, ok=False)]
    s = compute_scores(results, {"verdict": "x"})
    assert s["verdict_produced"] == 1.0
    assert s["availability_ratio"] == 0.75
    assert round(s["length_compliance"], 2) == 0.67  # 100 and 70 ok, 400 bloated
    assert s["grounded_ratio"] == 0.5


def test_no_verdict_and_no_results() -> None:
    assert compute_scores([], None) == {"verdict_produced": 0.0}


def test_publish_scores_noop_without_langfuse_and_tolerates_failures(monkeypatch) -> None:
    from app import scoring

    scoring.publish_scores("d", {"x": 1.0})  # tracing disabled in tests -> silent no-op

    class Boom:
        def create_score(self, **_):
            raise RuntimeError("down")

    monkeypatch.setattr(scoring, "get_langfuse", lambda: Boom())
    scoring.publish_scores("d", {"x": 1.0})  # must not raise


def test_scores_sent_with_session_id(monkeypatch) -> None:
    from app import scoring

    calls = []

    class Fake:
        def create_score(self, **kw):
            calls.append(kw)

        def flush(self):
            pass

    monkeypatch.setattr(scoring, "get_langfuse", lambda: Fake())
    scoring.publish_scores("debate-1", {"length_compliance": 0.9})
    assert calls == [
        {
            "name": "length_compliance",
            "value": 0.9,
            "session_id": "debate-1",
            "data_type": "NUMERIC",
        }
    ]
