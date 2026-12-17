"""Numbered evidence: what experts may cite, and the checks a citation must pass.

A source is {"url", "title", "text"}, where text is the passage the expert was shown.
"""

import re
from typing import Any
from urllib.parse import urlsplit

Source = dict[str, Any]


def numbers(text: str) -> set[str]:
    """Figures in a text, comparable across formats: "$1,200.00" and "1200" are the same."""
    found = set()
    for raw in re.findall(r"\d+(?:[.,]\d+)*", text):
        plain = re.sub(r"[.,](?=\d{3}(?!\d))", "", raw).replace(",", ".")
        found.add(plain.rstrip("0").rstrip(".") if "." in plain else plain)
    return found


def domain(url: str) -> str:
    return (urlsplit(url).hostname or "").removeprefix("www.")


def list_evidence(sources: list[Source], *, with_text: bool = True) -> str:
    """The numbered list a model picks citations from."""
    return "\n".join(
        f"[{i}] {s.get('title') or domain(s['url'])} ({domain(s['url'])})"
        + (f": {s.get('text', '')}" if with_text else "")
        for i, s in enumerate(sources, 1)
    )


_MONEY = r"[$€£]|USD|EUR|GBP|TND|dollars?|euros?|pounds?|dinars?"
_FIGURE = re.compile(
    rf"(?P<before>(?:{_MONEY})\s*)?(?P<n>\d+(?:[.,]\d+)*)(?P<after>\s*(?:%|percent|million|billion"
    rf"|[kKMBx]\b|{_MONEY}))?"
)
_CONVERSION = re.compile(r"\((?:about|around|approximately|roughly|≈|~)[^)]*\)", re.I)
_GUESS = re.compile(r"\b(?:estimate|guess|say|if|suppose|roughly)\b", re.I)


def statistics(text: str) -> set[str]:
    """Figures that claim to be facts. "Two weeks", "20 seats" or a year need no source; a
    percentage, an amount of money or a large number does. Openly labelled guesses are fine."""
    found: set[str] = set()
    for sentence in re.split(r"(?<=[.!?;])\s+", _CONVERSION.sub("", text)):
        if _GUESS.search(sentence):
            continue
        for m in _FIGURE.finditer(sentence):
            (value,) = numbers(m["n"])
            year = re.fullmatch(r"(19|20)\d\d", m["n"])
            if m["before"] or m["after"] or (float(value) > 100 and not year):
                found.add(value)
    return found


def made_up(text: str, sources: list[Source], known: str = "") -> set[str]:
    """Statistics that appear in none of the sources, nor in what was already known."""
    seen = known + " ".join(f" {s.get('title', '')} {s.get('text', '')}" for s in sources)
    return statistics(text) - numbers(seen)


def without_made_up(text: str, sources: list[Source], known: str = "") -> str:
    """The text minus the sentences that state made-up statistics."""
    kept = [s for s in re.split(r"(?<=[.!?])\s+", text) if not made_up(s, sources, known)]
    return " ".join(kept)


def _words(text: str) -> set[str]:
    return {w[:7] for w in re.findall(r"[^\W\d_]{4,}", text.lower())}


def cite(text: str, number: int, sources: list[Source], known: str = "") -> Source | None:
    """The source behind a statement, or None: a wrong link is worse than an honest "no source".
    It must contain the statement's figures and be about the same thing. Starts with the one the
    model named; a statistic that the model forgot to cite is looked up in the others."""
    facts = statistics(text) - numbers(known)
    named = sources[int(number) - 1 : int(number)] if number >= 1 else []
    for source in [*named, *(sources if facts else [])]:
        page = f"{source.get('title', '')} {source.get('text', '')}"
        shared_words = len(_words(text) & _words(page))
        confirmed = bool(facts) and source in named  # named, and it does contain the figure
        if facts <= numbers(page) and (confirmed or shared_words >= 2):
            return source
    return None


def inherit(text: str, reasons: list[dict[str, Any]]) -> Source | None:
    """The source of the reason this statement retells, if it clearly retells one."""
    words = _words(text)
    best: tuple[float, Source | None] = (0.4, None)
    for r in reasons:
        if r.get("source") and words:
            share = len(words & _words(r["text"])) / len(words)
            best = max(best, (share, r["source"]), key=lambda x: x[0])
    return best[1]


def pool(results: list[dict[str, Any]], limit: int = 12) -> list[Source]:
    """Sources from every expert, taken in turns so that nobody's research crowds out the rest."""
    queues = [
        [s for used in r.get("grounding_used") or [] for s in used.get("sources", [])]
        for r in results
    ]
    out: dict[str, Source] = {}
    for rank in range(max(map(len, queues), default=0)):
        for q in queues:
            if rank < len(q):
                out.setdefault(q[rank]["url"], q[rank])
    return list(out.values())[:limit]
