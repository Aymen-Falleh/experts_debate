from langchain_core.runnables import RunnableLambda

from experts_shared.position_chain import build_position_chain
from experts_shared.prompts import POSITION_WORD_LIMIT, REBUTTAL_WORD_LIMIT, format_context
from experts_shared.schemas import Position


class StubLLM:
    """Minimal stand-in: records the prompt it receives and returns a fixed Position."""

    def __init__(self, summary: str = "Support: clear niche, low CAC.") -> None:
        self.seen = None
        self.summary = summary

    def with_structured_output(self, schema, **_kwargs):
        def _call(prompt_value):
            self.seen = prompt_value.to_string()
            return schema(
                stance="support", summary=self.summary, reasons=[{"text": "a"}], confidence=0.7
            )

        return RunnableLambda(_call)


def _inputs(context: str = "") -> dict:
    return {
        "role": "marketing",
        "focus": "audience fit",
        "idea": "An app for dog walkers",
        "context": context,
    }


def test_chain_returns_position_and_injects_role() -> None:
    llm = StubLLM()
    out = build_position_chain(llm).invoke(_inputs())
    assert isinstance(out, Position)
    assert "marketing expert" in llm.seen
    assert f"{POSITION_WORD_LIMIT} words" in llm.seen


def test_rebuttal_uses_shorter_limit_and_context() -> None:
    llm = StubLLM()
    ctx = format_context({"engineer": "Too complex"})
    build_position_chain(llm, rebuttal=True).invoke(_inputs(ctx))
    assert f"{REBUTTAL_WORD_LIMIT} words" in llm.seen
    assert "engineer: Too complex" in llm.seen


def test_format_context_empty() -> None:
    assert format_context(None) == ""


def test_position_validation_rejects_bad_confidence() -> None:
    import pytest
    from pydantic import ValidationError

    with pytest.raises(ValidationError):
        Position(stance="support", summary="x", reasons=["a"], confidence=1.5)


def test_rebuttal_context_separates_own_position_from_the_others() -> None:
    ctx = format_context(
        {"sales": "[support] Good margins", "engineer": "[oppose] Hard"}, me="sales"
    )
    own, others = ctx.split("The other experts said in round 1:")
    assert "Your own round 1 position: [support] Good margins" in own
    assert "engineer: [oppose] Hard" in others and "Good margins" not in others
    assert "Keep your stance unless" in ctx
