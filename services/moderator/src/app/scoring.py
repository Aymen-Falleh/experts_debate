"""Deterministic quality scores for a finished debate, attached to its Langfuse session."""

import logging
from typing import Any

from experts_shared.prompts import POSITION_WORD_LIMIT, REBUTTAL_WORD_LIMIT
from experts_shared.tracing import get_langfuse

log = logging.getLogger(__name__)
TOLERANCE = 1.25  # prompts ask for <=N words; allow 25% slack before calling it bloated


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
