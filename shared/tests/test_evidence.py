from experts_shared.evidence import (
    cite,
    inherit,
    list_evidence,
    made_up,
    numbers,
    pool,
    statistics,
    without_made_up,
)

A = {"url": "https://www.a.test/p", "title": "Prices", "text": "Plans cost $1,200 a year"}
B = {"url": "https://b.test", "title": "", "text": "Growth of 4.50% in 2025"}


def test_same_figure_in_different_formats() -> None:
    assert numbers("$1,200.00 and 4.50%") == numbers("1200 or 4.5") == {"1200", "4.5"}


def test_only_factual_figures_need_a_source() -> None:
    text = (
        "In 2025, 2 founders need 6 weeks. 60% of shops pay $30. Costs hit 1,500. My estimate: 40%."
    )
    assert statistics(text) == {"60", "30", "1500"}


def test_made_up_statistics_are_found_and_cut() -> None:
    text = "Plans cost $1,200 a year. But 60% of owners refuse. Ask them first."
    assert made_up(text, [A, B]) == {"60"}
    assert without_made_up(text, [A, B]) == "Plans cost $1,200 a year. Ask them first."


def test_a_citation_must_support_the_statement() -> None:
    assert cite("Rival plans cost $1200 yearly", 1, [A, B]) == A
    assert cite("Rival plans cost $900", 1, [A, B]) is None  # figure not on the page
    assert cite("Dogs love walking outside", 1, [A, B]) is None  # about something else
    assert cite("At 60 euros it loses to plans that cost $1200", 1, [A], known="60 euros") == A
    assert cite("Plans cost less", 3, [A, B]) is None and cite("Plans cost less", 0, [A]) is None


def test_a_statistic_without_a_citation_is_looked_up() -> None:
    assert cite("Rival plans cost $1200", 0, [B, A]) == A


def test_a_retold_reason_keeps_its_source() -> None:
    reasons = [{"text": "Competing yearly plans already cost less", "source": A}]
    assert inherit("Competing plans cost less", reasons) == A
    assert inherit("Dogs need walking", reasons) is None


def test_pool_takes_turns_and_keeps_each_page_once() -> None:
    def result(*sources):
        return {"grounding_used": [{"tool": "search", "sources": list(sources)}]}

    c = {"url": "https://c.test", "title": "C", "text": "c"}
    assert pool([result(A, c), result(B, A), {"grounding_used": None}]) == [A, B, c]


def test_list_falls_back_to_the_site_name() -> None:
    assert list_evidence([A, B], with_text=False) == "[1] Prices (a.test)\n[2] b.test (b.test)"
