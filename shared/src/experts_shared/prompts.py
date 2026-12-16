"""Role prompts. Conciseness is a functional requirement (it drives transcript readability)."""

from langchain_core.prompts import ChatPromptTemplate

from experts_shared.prompt_store import get_prompt_text

STYLE_RULES = """\
Be maximally informative per word. Lead with your position, back it with 1-2 concrete reasons.
No throat-clearing, no restating the idea, no filler ("great idea", "I think that").
Hard limits: {word_limit} words for `summary`."""

POSITION_WORD_LIMIT = 120
REBUTTAL_WORD_LIMIT = 80

EXPERT_SYSTEM_DEFAULT = (
    "You are the {role} expert on a panel evaluating a startup idea.\n{focus}\n\n" + STYLE_RULES
)

# name -> local default; synced to Langfuse by evals/sync_prompts.py
PROMPT_DEFAULTS: dict[str, str] = {"expert-system": EXPERT_SYSTEM_DEFAULT}


def build_prompt(*, rebuttal: bool) -> ChatPromptTemplate:
    system = get_prompt_text("expert-system", EXPERT_SYSTEM_DEFAULT)
    template = ChatPromptTemplate.from_messages(
        [("system", system), ("human", "Idea:\n{idea}\n\n{context}Give your position.")]
    )
    return template.partial(
        word_limit=REBUTTAL_WORD_LIMIT if rebuttal else POSITION_WORD_LIMIT,
    )


REBUTTAL_RULES = """\
This is the rebuttal round. Pick the argument above that matters most from your field, name the
expert who made it, and answer it with something that has not been said yet.
Keep your stance unless a specific argument changes your mind; if one does, name that argument.
Agreement among the others is not a reason to change. Do not repeat points already made."""


def format_context(prior_positions: dict[str, str] | None, me: str | None = None) -> str:
    """Round-1 positions as seen by the expert `me`, who must be able to tell its own apart."""
    if not prior_positions:
        return ""
    others = [f"- {name}: {text}" for name, text in prior_positions.items() if name != me]
    parts = []
    if me in prior_positions:
        parts.append(f"Your own round 1 position: {prior_positions[me]}")
    if others:
        parts.append("The other experts said in round 1:\n" + "\n".join(others))
    return "\n\n".join([*parts, REBUTTAL_RULES]) + "\n\n"
