"""Confidence scoring of OCR-guessed title/author against candidates (pure function)."""

import pytest

from booklib.services.match_score import confidence

HOBBIT = ("The Hobbit", ["J.R.R. Tolkien"])
CRIME = ("Crime and Punishment", ["Fyodor Dostoevsky"])
FELLOWSHIP = ("The Fellowship of the Ring", ["J.R.R. Tolkien"])


def score(query_title: str, query_author: str | None, book: tuple[str, list[str]]) -> float:
    return confidence(query_title, query_author, book[0], book[1])


def test_exact_match_scores_near_one() -> None:
    assert score("The Hobbit", "J.R.R. Tolkien", HOBBIT) >= 0.99


def test_case_accents_and_punctuation_do_not_matter() -> None:
    assert score("THE HOBBIT!", "tolkien", HOBBIT) >= 0.9
    assert confidence("Die Verwandlung", "Franz Kafka", "Die Verwandlung", ["Kafka, Franz"]) >= 0.95
    assert confidence("fiodor", None, "Fiódor", []) >= 0.95


@pytest.mark.parametrize(
    "ocr",
    [
        "Crirne and Punishrnent",  # rn read for m
        "Cr1me and Punishment",  # 1 read for i
        "CRIME AND PUNISHMNT",  # dropped letter
        "Crime  and\nPunishment ,",  # layout noise
        "Crime and Punishment Penguin Classics",  # extra words from the cover
    ],
)
def test_ocr_noise_still_ranks_the_intended_book_far_above_others(ocr: str) -> None:
    right = score(ocr, "Dostoevsky", CRIME)
    wrong = max(score(ocr, "Dostoevsky", HOBBIT), score(ocr, "Dostoevsky", FELLOWSHIP))
    assert right >= 0.7
    assert right - wrong >= 0.35


def test_unrelated_books_score_low() -> None:
    assert score("Crime and Punishment", "Dostoevsky", HOBBIT) < 0.35


def test_author_helps_to_disambiguate_equal_titles() -> None:
    query = ("Punishment", "Dostoevsky")
    assert confidence(*query, "Punishment", ["Fyodor Dostoevsky"]) > confidence(
        *query, "Punishment", ["Peter Watkins"]
    )


def test_missing_author_in_the_query_scores_on_the_title_alone() -> None:
    assert score("The Hobbit", None, HOBBIT) >= 0.99
    assert score("The Hobbit", "", HOBBIT) >= 0.99


def test_subtitle_counts_as_part_of_the_title() -> None:
    plain = confidence(
        "Was es bedeutet gesund zu sein Philosophie der Medizin",
        None,
        "Was es bedeutet, gesund zu sein",
        [],
    )
    full = confidence(
        "Was es bedeutet gesund zu sein Philosophie der Medizin",
        None,
        "Was es bedeutet, gesund zu sein",
        [],
        "Philosophie der Medizin",
    )
    assert full >= plain
    assert full >= 0.95


def test_stopwords_alone_do_not_make_a_match() -> None:
    assert confidence("The", None, "The Hobbit", []) < 0.5


def test_empty_input_scores_zero() -> None:
    assert confidence("", None, "The Hobbit", []) == 0.0
    assert confidence("???", "!!!", "The Hobbit", ["Tolkien"]) == 0.0


def test_result_is_bounded_and_rounded() -> None:
    value = score("The Hobbitt", "J R R Tolkien", HOBBIT)
    assert 0 <= value <= 1
    assert value == round(value, 3)
