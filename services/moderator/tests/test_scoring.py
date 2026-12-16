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


def test_groupthink_scores() -> None:
    def say(agent, round_, stance, text):
        return {
            "agent": agent,
            "round": round_,
            "availability": "ok",
            "position": {"summary": text, "stance": stance},
        }

    same = "the margins are far too thin to work"
    s = compute_scores(
        [
            say("sales", 1, "support", "a"),
            say("product", 1, "oppose", "b"),
            say("sales", 2, "oppose", same),
            say("product", 2, "oppose", same),
        ],
        {"verdict": "x"},
    )
    assert s["stance_change_rate"] == 0.5
    assert s["round2_unanimous"] == 1.0 and s["round2_overlap"] == 1.0

    distinct = compute_scores(
        [say("sales", 2, "support", "buyers pay early"), say("product", 2, "oppose", same)], None
    )
    assert distinct["round2_unanimous"] == 0.0 and distinct["round2_overlap"] == 0.0
