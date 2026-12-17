from app.scene import check_lines, closing_lines, fallback_lines
from experts_shared.schemas import Line, Scene

WALMART = {
    "url": "https://walmart.test",
    "title": "Cactus spikes",
    "text": "Walmart sells six for $12.99",
}
ANSWERS = {
    "sales": {
        "stance": "oppose",
        "summary": "Nobody pays 60 euros. Walmart sells six for $12.99.",
        "reasons": [{"text": "Cheap rivals", "source": WALMART}],
    },
    "product": {"stance": "mixed", "summary": "Cut the pump. Ship the lamp.", "reasons": []},
}


def line(speaker, text, to="moderator", source=0):
    return Line(speaker=speaker, to=to, mood="firm", text=text, source=source)


def check(*lines):
    return check_lines(Scene(lines=list(lines)), ANSWERS, [WALMART], "A lamp for 60 euros", {})


BASE = [line("moderator", "Who pays 60 euros?"), line("product", "Cut the pump.", to="sales")]


def test_lines_nobody_could_have_said_are_dropped() -> None:
    out = check(
        *BASE,
        line("sales", "Nobody. Walmart sells six for $12.99.", source=1),
        line("engineer", "I never answered."),
        line("sales", "The market shrank 37% last year."),
    )
    assert [x["speaker"] for x in out] == ["moderator", "product", "sales"]
    assert out[2]["source"] == WALMART


def test_nobody_talks_about_themselves_by_name() -> None:
    out = check(*BASE, line("sales", "Marcus is right."), line("sales", "Marcus: Daniel is right."))
    assert [x["text"] for x in out if x["speaker"] == "sales"] == ["Daniel is right."]


def test_an_expert_left_out_still_speaks() -> None:
    out = check(*BASE, line("product", "Ship the lamp."))
    assert [x["text"] for x in out if x["speaker"] == "sales"] == ["Nobody pays 60 euros."]


def test_too_many_bad_lines_reject_the_whole_scene() -> None:
    assert check(*BASE, *[line("engineer", "x")] * 4) == []


def test_markup_is_never_read_aloud_and_absent_people_are_not_addressed() -> None:
    out = check(*BASE, line("sales", "**Walmart** wins [1]", to="engineer"))
    assert out[2]["text"] == "Walmart wins" and out[2]["to"] == "all"


def test_fallback_uses_their_own_sentences() -> None:
    texts = [x["text"] for x in fallback_lines(ANSWERS, 1)]
    assert texts[1:] == [
        "Nobody pays 60 euros.",
        "Walmart sells six for $12.99.",
        "Cut the pump.",
        "Ship the lamp.",
    ]


def test_no_closing_without_a_decision() -> None:
    assert closing_lines({"decision": None, "verdict": "x"}) == []
