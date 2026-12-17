import groq
import httpx
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.runnables import RunnableLambda

from experts_shared.schemas import Position, Selection, Verdict
from experts_shared.structured import format_hint, structured

PROMPT = ChatPromptTemplate.from_messages([("system", "You judge."), ("human", "idea")]).invoke({})


class FlakyLLM:
    def __init__(self, failures: int) -> None:
        self.calls = 0
        self.failures = failures
        self.seen = None

    def with_structured_output(self, schema, **kwargs):
        assert kwargs == {"method": "json_schema", "strict": True}

        def run(prompt):
            self.seen = prompt
            self.calls += 1
            if self.calls <= self.failures:
                req = httpx.Request("POST", "http://x")
                raise groq.BadRequestError(
                    "Tool choice is required, but model did not call a tool",
                    response=httpx.Response(400, request=req),
                    body=None,
                )
            return Verdict(
                decision="go",
                verdict="ok",
                first_test="t",
                confidence=0.5,
                dissent_summary="none",
                points=[],
            )

        return RunnableLambda(run)


def test_retries_a_bad_generation() -> None:
    llm = FlakyLLM(failures=2)
    assert structured(llm, Verdict).invoke(PROMPT).verdict == "ok"  # type: ignore[arg-type]
    assert llm.calls == 3


def test_gives_up_after_three_attempts() -> None:
    llm = FlakyLLM(failures=5)
    try:
        structured(llm, Verdict).invoke(PROMPT)  # type: ignore[arg-type]
    except groq.BadRequestError:
        assert llm.calls == 3
    else:
        raise AssertionError("expected BadRequestError")


def test_format_hint_is_added_to_the_system_message() -> None:
    llm = FlakyLLM(failures=0)
    structured(llm, Verdict).invoke(PROMPT)  # type: ignore[arg-type]
    system, human = llm.seen.to_messages()
    assert system.text.startswith("You judge.") and '"dissent_summary": string' in system.text
    assert human.text == "idea"


def test_format_hint_describes_enums_lists_and_ranges() -> None:
    hint = format_hint(Position)
    assert '"stance": one of "support", "oppose", "mixed"' in hint
    assert '"reasons": list (1-4 items, each object' in hint
    assert '"confidence": number from 0 to 1' in hint
    assert '"marketing"' in format_hint(Selection)


def test_list_fields_come_last() -> None:
    """The model drops whichever key follows a list, so lists must close the object."""
    for schema in (Position, Selection, Verdict):
        kinds = [p.get("type") for p in schema.model_json_schema()["properties"].values()]
        assert "array" not in kinds[:-1]


def test_format_hint_describes_lists_of_objects() -> None:
    hint = format_hint(Verdict)
    assert (
        '"points": list (0-12 items, each object with keys "side": one of "reason", "pro"' in hint
    )
    assert "$ref" not in hint
