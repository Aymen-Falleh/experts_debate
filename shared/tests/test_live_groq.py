"""Opt-in: `uv run pytest -m live`. Hits the real Groq free tier."""

import pytest

from experts_shared.llm import get_chat_model
from experts_shared.position_chain import build_position_chain
from experts_shared.prompts import POSITION_WORD_LIMIT

pytestmark = pytest.mark.live


def test_live_position_is_valid_and_concise() -> None:
    chain = build_position_chain(get_chat_model(agent=True))
    pos = chain.invoke(
        {
            "role": "engineer",
            "focus": "Judge technical feasibility and build complexity.",
            "idea": "A marketplace connecting dog walkers with owners, with live GPS tracking.",
            "context": "",
        }
    )
    assert len(pos.summary.split()) <= POSITION_WORD_LIMIT * 1.5
