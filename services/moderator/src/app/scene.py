"""Turns one round of written positions into a conversation that can be acted out.

The experts' own answers stay the record. This step may only change the wording: a line whose
speaker never answered, or that states a figure its speaker never used, is thrown away.
"""

import asyncio
import logging
import re
from typing import Any

from langchain_core.language_models import BaseChatModel
from langchain_core.prompts import ChatPromptTemplate

from experts_shared.cast import CAST, name_of
from experts_shared.evidence import Source, cite, inherit, list_evidence, made_up
from experts_shared.prompt_store import get_prompt_text
from experts_shared.schemas import Scene
from experts_shared.structured import structured
from experts_shared.tracing import build_run_config

log = logging.getLogger(__name__)

MAX_LINE_WORDS = 40  # the prompt asks for 22

SCENE_SYSTEM = """\
You are a screenwriter. Turn the experts' written answers into a tense, natural conversation around
a table, as in a good drama about real people deciding whether an idea is worth it.

The people:
{people}

Rules:
- 9 to 11 lines. At most 22 words per line, and vary it: several lines are under eight words.
- It is one conversation: people answer the line before, use first names, interrupt, concede,
  challenge, ask each other questions. Never a row of separate statements.
- They are judging someone else's idea: "this idea", never "our app" or "we". Nobody says their own
  name or talks about themselves in the third person.
- Each person must sound like themselves. Write how people talk when money is at stake:
  contractions, half sentences, questions. Say "nobody will pay that", not "willingness to pay is
  low"; say "you'd work eight hours just to earn it back", not "the payback period is long". No
  business jargon, lists, headings, stage directions or markdown.
- Use first names often, above all when disagreeing: "Come on, Maya." "Leo's right." "Hold on."
- The tone to aim for (never reuse these words):
  A: "Three hundred a month? For a spreadsheet?" B: "For not losing your licence, Sam. They already
  pay a lawyer four times that." A: "Who does? Name one."
- These people must all speak, at least once each: {names}. Everyone keeps their own stance and
  arguments. Do not add facts, figures, companies or opinions that are not in their answer.
- Keep the most useful concrete points: names, prices, risks, and what to change.
- `to` is the person the line is addressed to, or "all". `mood` is how the speaker feels saying it.
- If a line states a fact that came with a source number, set `source` to that number, else 0.
  Say it naturally ("Walmart sells one for twelve dollars"); never read out a number or a link.
{part}"""

OPENING = """\
- The moderator speaks first, in at most 14 words: puts the idea on the table and turns to someone.
  The moderator's last line sums up the real disagreement as one sharp question."""
CLASH = """\
- This is the second act: they push back on each other, starting from where they left off. Let
  anyone who changed their stance say so and why. The moderator's last line says they have heard
  enough, without any hint of the decision."""


def _prompt() -> ChatPromptTemplate:
    sys = get_prompt_text("moderator-scene-system", SCENE_SYSTEM)
    return ChatPromptTemplate.from_messages(
        [
            ("system", sys),
            ("human", "Idea:\n{idea}\n\n{before}Answers:\n{answers}\n\nSources:\n{sources}"),
        ]
    )


def _said(position: dict[str, Any]) -> str:
    return " ".join([position["summary"], *(r["text"] for r in position.get("reasons", []))])


def _sentences(text: str, most: int) -> list[str]:
    found = re.findall(r"[^.!?]+(?:\.(?=\d)[^.!?]+)*[.!?]*\s*", text) or [text]
    return [s.strip() for s in found if s.strip()][:most]


def fallback_lines(answers: dict[str, dict[str, Any]], round_: int) -> list[dict[str, Any]]:
    """The experts' own words in short pieces, for when no scene could be written."""
    opening = (
        "Let's hear where everyone stands." if round_ == 1 else "You've heard each other. Respond."
    )
    lines = [_line("moderator", "all", "calm", opening)]
    mood = {"support": "confident", "oppose": "firm", "mixed": "thoughtful"}
    for agent, pos in answers.items():
        for s in _sentences(pos["summary"], 3):
            lines.append(_line(agent, "moderator", mood.get(pos.get("stance", ""), "calm"), s))
    return lines


def _line(
    speaker: str, to: str, mood: str, text: str, source: Source | None = None
) -> dict[str, Any]:
    return {"speaker": speaker, "to": to, "mood": mood, "text": text, "source": source}


def check_lines(
    scene: Scene,
    answers: dict[str, dict[str, Any]],
    sources: list[Source],
    idea: str,
    history: dict[str, str],
) -> list[dict[str, Any]]:
    """Keep only lines their speaker could have said. Empty if too little is left to play."""
    everyone = " ".join([idea, *map(_said, answers.values()), *history.values()])
    kept = []
    for line in scene.lines:
        if line.speaker != "moderator" and line.speaker not in answers:
            continue
        text = re.sub(r"\s*\[\d+\]|[*_#]", "", line.text).strip()
        mine = (
            everyone
            if line.speaker == "moderator"
            else f"{idea} {_said(answers[line.speaker])} {history.get(line.speaker, '')}"
        )
        me = name_of(line.speaker)
        text = re.sub(rf"^(?:{me}|{line.speaker})\s*:\s*", "", text, flags=re.I)  # script style
        if re.search(rf"\b{me}\b", text):
            log.info("dropped a line in which %s talks about themselves", line.speaker)
            continue
        # A figure is fine if someone on the panel said it; otherwise it was made up.
        if not text or len(text.split()) > MAX_LINE_WORDS or made_up(text, sources, everyone):
            log.info("dropped a scene line by %s: %s", line.speaker, text)
            continue
        mine_reasons = answers.get(line.speaker, {}).get("reasons", [])
        source = cite(text, line.source, sources, known=mine) or inherit(text, mine_reasons)
        to = line.to if line.to in ("all", "moderator") or line.to in answers else "all"
        kept.append(_line(line.speaker, to, line.mood, text, source))
    if len(kept) < max(3, len(scene.lines) // 2):
        return []
    # Nobody who answered may be silently cut from the scene.
    speakers = {line["speaker"] for line in kept}
    for agent, pos in answers.items():
        if agent not in speakers:
            own = _line(agent, "moderator", "firm", _sentences(pos["summary"], 1)[0])
            kept.insert(max(1, len(kept) - 1), own)
    return kept


async def write_scene(
    llm: BaseChatModel,
    *,
    debate_id: str,
    idea: str,
    round_: int,
    results: list[dict[str, Any]],
    sources: list[Source],
    previous: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Never raises: a debate must not stop because its staging failed."""
    ok = [r for r in results if r.get("position")]
    answers = {r["agent"]: r["position"] for r in ok if r["round"] == round_}
    if not answers:
        return []
    earlier = {r["agent"]: r["position"] for r in ok if r["round"] < round_}
    index = {s["url"]: i for i, s in enumerate(sources, 1)}

    def number(reason: dict[str, Any]) -> str:
        found = index.get((reason.get("source") or {}).get("url"))
        return f" [{found}]" if found else ""

    def written(agent: str, pos: dict[str, Any]) -> str:
        was, stance = earlier.get(agent, {}).get("stance"), pos.get("stance")
        changed = f", was {was} in round 1" if was and was != stance else ""
        reasons = "".join(f"\n  - {r['text']}{number(r)}" for r in pos.get("reasons", []))
        return f"{name_of(agent)} ({agent}, {stance}{changed}): {pos['summary']}{reasons}"

    people = "\n".join(
        f"- {name} (`{a}`), {manner}"
        for a, (name, manner) in CAST.items()
        if a == "moderator" or a in answers
    )
    before = (
        "How the conversation went so far:\n"
        + "\n".join(f"{name_of(p['speaker'])}: {p['text']}" for p in previous[-6:])
        + "\n\n"
        if previous
        else ""
    )
    cfg = build_run_config(debate_id=debate_id, run_name=f"scene-{round_}")
    try:
        chain = await asyncio.to_thread(_prompt) | structured(llm, Scene)
        scene = await chain.ainvoke(
            {
                "people": people,
                "names": ", ".join(name_of(a) for a in answers),
                "part": OPENING if round_ == 1 else CLASH,
                "idea": idea,
                "before": before,
                "answers": "\n".join(written(a, p) for a, p in answers.items()),
                "sources": list_evidence(sources, with_text=False) or "none",
            },
            cfg,
        )
        history = {a: _said(p) for a, p in earlier.items()}
        if lines := check_lines(scene, answers, sources, idea, history):
            return lines
        log.warning("scene %s failed its checks; using the original answers", round_)
    except Exception:  # including quota: the original answers can be played instead
        log.warning("could not write scene %s; using the original answers", round_, exc_info=True)
    return fallback_lines(answers, round_)


SPOKEN_DECISION = {
    "go": "My decision: go.",
    "go_with_changes": "My decision: go, but not like this. Change it first.",
    "no_go": "My decision: don't build this.",
}


def closing_lines(verdict: dict[str, Any]) -> list[dict[str, Any]]:
    """The moderator says the verdict aloud, just before the report."""
    said = SPOKEN_DECISION.get(verdict.get("decision") or "")
    if not said:
        return []
    return [
        _line("moderator", "all", "firm", said),
        _line("moderator", "all", "calm", verdict["verdict"]),
    ]
