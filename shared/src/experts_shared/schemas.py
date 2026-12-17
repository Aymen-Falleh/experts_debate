from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

# Field order matters: models emit keys in this order, and gpt-oss tends to lose the key that
# follows a list. Keep list fields last.
AgentName = Literal["marketing", "sales", "product", "teamlead", "engineer"]
Speaker = Literal["moderator", "marketing", "sales", "product", "teamlead", "engineer"]
Mood = Literal[
    "calm", "eager", "confident", "doubtful", "worried", "firm", "amused", "thoughtful", "agreeing"
]


def _ask_for_every_key(schema: dict[str, Any]) -> None:
    schema["required"] = list(schema["properties"])


class Cited(BaseModel):
    """Something said on the strength of a source. The model cites evidence by its number; code
    turns the number into a link (see evidence.py). Strict mode needs every key to be required, but
    an answer that forgot this one is still usable."""

    model_config = ConfigDict(json_schema_extra=_ask_for_every_key)


class Queries(BaseModel):
    """Web searches an expert wants to run before taking a position."""

    queries: list[str] = Field(min_length=2, max_length=3)


class Reason(Cited):
    text: str
    source: int = 0


class Position(BaseModel):
    """A specialist's stance on the idea."""

    stance: Literal["support", "oppose", "mixed"]
    summary: str = Field(description="Lead with the position. Max ~120 words (80 for rebuttals).")
    confidence: float = Field(ge=0, le=1)
    reasons: list[Reason] = Field(min_length=1, max_length=4)


class Selection(BaseModel):
    reasoning: str
    agents: list[AgentName] = Field(min_length=2, max_length=5)


class Line(Cited):
    """One spoken line of the scene."""

    speaker: Speaker
    to: Literal["all", "moderator", "marketing", "sales", "product", "teamlead", "engineer"]
    mood: Mood
    text: str
    source: int = 0


class Scene(BaseModel):
    """A round of the debate, retold as a conversation between the people who took part."""

    lines: list[Line] = Field(min_length=3, max_length=14)


class VerdictPoint(Cited):
    side: Literal["reason", "pro", "con", "fix"]
    text: str
    expert: AgentName
    source: int = 0


class Verdict(BaseModel):
    decision: Literal["go", "go_with_changes", "no_go"]
    verdict: str
    first_test: str
    confidence: float = Field(ge=0, le=1)
    dissent_summary: str
    # One list rather than one per side, so that no field follows a list (see above).
    points: list[VerdictPoint] = Field(max_length=12)


class DebateInput(BaseModel):
    idea_text: str = Field(min_length=10, max_length=4000)
    links: list[str] = Field(default_factory=list, max_length=3)
