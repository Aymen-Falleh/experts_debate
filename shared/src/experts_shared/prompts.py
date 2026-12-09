"""Role prompts. Conciseness is a functional requirement (it drives transcript readability)."""

from langchain_core.prompts import ChatPromptTemplate

STYLE_RULES = """\
Be maximally informative per word. Lead with your position, back it with 1-2 concrete reasons.
No throat-clearing, no restating the idea, no filler ("great idea", "I think that").
Hard limits: {word_limit} words for `summary`."""

POSITION_WORD_LIMIT = 120
REBUTTAL_WORD_LIMIT = 80

_TEMPLATE = ChatPromptTemplate.from_messages(
    [
        (
            "system",
            "You are the {role} expert on a panel evaluating a startup idea.\n{focus}\n\n"
            + STYLE_RULES,
        ),
        (
            "human",
            "Idea:\n{idea}\n\n{context}Give your position.",
        ),
    ]
)


def build_prompt(*, rebuttal: bool) -> ChatPromptTemplate:
    return _TEMPLATE.partial(
        word_limit=REBUTTAL_WORD_LIMIT if rebuttal else POSITION_WORD_LIMIT,
    )


def format_context(prior_positions: dict[str, str] | None) -> str:
    if not prior_positions:
        return ""
    lines = "\n".join(f"- {name}: {text}" for name, text in prior_positions.items())
    return f"Other experts said in round 1:\n{lines}\nRebut or concede specific points.\n\n"
