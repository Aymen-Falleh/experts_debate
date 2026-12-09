import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent))

from evalkit import Judgement, compare, summarize, to_results, transcript  # noqa: E402

DEBATE = {
    "idea_text": "dog app",
    "verdict": "Go",
    "dissent_summary": "none",
    "rounds": [
        {
            "round": 1,
            "messages": [
                {
                    "agent": "sales",
                    "availability": "ok",
                    "content": "fine",
                    "position": {"summary": "fine"},
                    "grounding_used": [{"tool": "search"}],
                },
                {
                    "agent": "product",
                    "availability": "unavailable",
                    "content": "",
                    "position": None,
                    "grounding_used": None,
                },
            ],
        }
    ],
}


def test_transcript_marks_unavailable_agents() -> None:
    t = transcript(DEBATE)
    assert "[round 1] sales: fine" in t and "product: UNAVAILABLE" in t and "VERDICT: Go" in t


def test_to_results_matches_scoring_shape() -> None:
    r = to_results(DEBATE)
    assert r[0] == {
        "agent": "sales",
        "round": 1,
        "availability": "ok",
        "position": {"summary": "fine"},
        "grounding_used": [{"tool": "search"}],
    }


def test_summarize_and_compare() -> None:
    s = summarize([{"a": 1.0, "b": 0.5}, {"a": 0.0}])
    assert s == {"a": 0.5, "b": 0.5}
    out = compare({"a": 0.5}, {"a": 0.75, "c": 1.0})
    assert "+0.250" in out and "n/a" in out


def test_judgement_bounds() -> None:
    import pytest
    from pydantic import ValidationError

    with pytest.raises(ValidationError):
        Judgement(concreteness=6, non_redundancy=1, verdict_grounding=1, rationale="x")


def test_dataset_is_well_formed() -> None:
    items = json.loads((Path(__file__).parent.parent / "ideas.json").read_text())
    assert len(items) >= 10 and len({i["id"] for i in items}) == len(items)
    assert all(len(i["idea"]) >= 10 for i in items)
