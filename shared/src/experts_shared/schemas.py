from typing import Literal

from pydantic import BaseModel, Field

# Field order matters: models emit keys in this order, and gpt-oss tends to lose the key that
# follows a list. Keep list fields last.
AgentName = Literal["marketing", "sales", "product", "teamlead", "engineer"]


class Position(BaseModel):
    """A specialist's stance on the idea."""

    stance: Literal["support", "oppose", "mixed"]
    summary: str = Field(description="Lead with the position. Max ~120 words (80 for rebuttals).")
    confidence: float = Field(ge=0, le=1)
    reasons: list[str] = Field(min_length=1, max_length=3, description="1-3 concrete reasons.")


class Selection(BaseModel):
    reasoning: str
    agents: list[AgentName] = Field(min_length=2, max_length=5)


class VerdictPoint(BaseModel):
    side: Literal["pro", "con"]
    text: str
    expert: AgentName


class Verdict(BaseModel):
    verdict: str
    confidence: float = Field(ge=0, le=1)
    dissent_summary: str
    # One list rather than separate pros and cons, so that no field follows a list (see above).
    points: list[VerdictPoint] = Field(max_length=6)


class DebateInput(BaseModel):
    idea_text: str = Field(min_length=10, max_length=4000)
    links: list[str] = Field(default_factory=list, max_length=3)
