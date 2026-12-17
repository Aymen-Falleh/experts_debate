"""Deterministic quality scores for a finished debate, attached to its Langfuse session."""

import logging
import re
from itertools import combinations
from typing import Any

from experts_shared.prompts import POSITION_WORD_LIMIT, REBUTTAL_WORD_LIMIT
from experts_shared.tracing import get_langfuse

log = logging.getLogger(__name__)
TOLERANCE = 1.25  # prompts ask for <=N words; allow 25% slack before calling it bloated


def _stances(ok: list[dict[str, Any]], round_: int) -> dict[str, str]:
    return {
        r["agent"]: r["position"]["stance"]
        for r in ok
        if r["round"] == round_ and r["position"].get("stance")
    }


def _overlap(texts: list[str]) -> float:
    """Mean share of three-word phrases that two texts have in common (0 = all distinct)."""
    grams = []
    for t in texts:
        words = re.findall(r"\w+", t.lower())
        grams.append({tuple(words[i : i + 3]) for i in range(len(words) - 2)})
    pairs = [(a, b) for a, b in combinations(grams, 2) if a and b]
    return sum(len(a & b) / min(len(a), len(b)) for a, b in pairs) / len(pairs) if pairs else 0.0


def compute_scores(
    results: list[dict[str, Any]], verdict: dict[str, Any] | None
) -> dict[str, float]:
    ok = [r for r in results if r["availability"] == "ok" and r.get("position")]
    scores: dict[str, float] = {"verdict_produced": 1.0 if verdict else 0.0}
    if results:
        scores["availability_ratio"] = len(ok) / len(results)
    if ok:
        within = 0
        for r in ok:
            limit = POSITION_WORD_LIMIT if r["round"] == 1 else REBUTTAL_WORD_LIMIT
            within += len(r["position"]["summary"].split()) <= limit * TOLERANCE
        scores["length_compliance"] = within / len(ok)
        r1 = [r for r in ok if r["round"] == 1]
        if r1:
            scores["grounded_ratio"] = sum(bool(r.get("grounding_used")) for r in r1) / len(r1)
        reasons = [x for r in ok for x in r["position"].get("reasons", []) if isinstance(x, dict)]
        if reasons:
            scores["cited_ratio"] = sum(bool(x.get("source")) for x in reasons) / len(reasons)
        before, after = _stances(ok, 1), _stances(ok, 2)
        both = before.keys() & after.keys()
        if both:
            scores["stance_change_rate"] = sum(before[a] != after[a] for a in both) / len(both)
        if len(after) > 1:
            scores["round2_unanimous"] = float(len(set(after.values())) == 1)
            scores["round2_overlap"] = _overlap(
                [r["position"]["summary"] for r in ok if r["round"] == 2]
            )
    return scores


def publish_scores(debate_id: str, scores: dict[str, float]) -> None:
    client = get_langfuse()
    if client is None:
        return
    try:
        for name, value in scores.items():
            client.create_score(name=name, value=value, session_id=debate_id, data_type="NUMERIC")
        client.flush()
    except Exception:
        log.warning("could not publish scores", exc_info=True)
