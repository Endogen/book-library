"""Fuzzy match of OCR-guessed title/author against a candidate. Pure functions.

Photo flow input comes from OCR of a cover, so it is noisy: wrong case, lost accents, glued or
split letters ('rn' read for 'm', '0' for 'o'), extra words (tagline, publisher). The score is
a confidence in [0, 1]: token level (each word is matched fuzzily and weighted by length, noise
words count little) combined with a whole-string ratio, so both 'clean typo' and 'right words,
lots of junk' inputs rank the intended book first.
"""

import re
from collections.abc import Sequence
from difflib import SequenceMatcher

from booklib.providers.normalise import ascii_fold

TITLE_WEIGHT = 0.7
_TOKEN = re.compile(r"[a-z0-9]+")
_STOPWORDS = frozenset(
    {"the", "a", "an", "of", "and", "or", "in", "on", "to", "for"}  # English
    | {"der", "die", "das", "und", "ein", "eine"}  # German
    | {"le", "la", "les", "el", "los", "de", "du", "des", "et"}  # French / Spanish
)
_OCR_CONFUSIONS = (("rn", "m"), ("vv", "w"), ("0", "o"), ("1", "l"), ("5", "s"))
_MIN_TOKEN_SIMILARITY = 0.75
_STOPWORD_WEIGHT = 0.25


def _tokens(text: str) -> list[str]:
    return _TOKEN.findall(ascii_fold(text))


def _canonical(token: str) -> str:
    for wrong, right in _OCR_CONFUSIONS:
        token = token.replace(wrong, right)
    return token


def _similarity(a: str, b: str) -> float:
    """Best of the plain ratio and the ratio after undoing common OCR letter confusions."""
    plain = SequenceMatcher(None, a, b).ratio()
    fixed = SequenceMatcher(None, _canonical(a), _canonical(b)).ratio()
    return max(plain, fixed)


def _weight(token: str) -> float:
    base = min(len(token), 8)
    return base * (_STOPWORD_WEIGHT if token in _STOPWORDS else 1.0)


def _coverage(source: Sequence[str], target: Sequence[str]) -> float:
    """Weighted share of ``source`` words that have a (fuzzy) counterpart in ``target``."""
    total = sum(_weight(t) for t in source)
    if not total or not target:
        return 0.0
    matched = 0.0
    for token in source:
        best = max(_similarity(token, other) for other in target)
        matched += _weight(token) * (best if best >= _MIN_TOKEN_SIMILARITY else 0.0)
    return matched / total


def _title_score(query: str, candidate: str) -> float:
    q_tokens, c_tokens = _tokens(query), _tokens(candidate)
    if not q_tokens or not c_tokens:
        return 0.0
    whole = SequenceMatcher(None, _canonical(" ".join(q_tokens)), _canonical(" ".join(c_tokens)))
    explained = _coverage(c_tokens, q_tokens)  # how much of the candidate title is in the OCR text
    used = _coverage(q_tokens, c_tokens)  # how much of the OCR text the candidate explains
    f_measure = 2 * explained * used / (explained + used) if explained + used else 0.0
    return max(whole.ratio(), f_measure)


def _author_score(query: str, candidate_authors: Sequence[str]) -> float:
    q_tokens = _tokens(query)
    scores = [_coverage(q_tokens, _tokens(author)) for author in candidate_authors]
    return max(scores, default=0.0)


def confidence(
    query_title: str,
    query_author: str | None,
    candidate_title: str,
    candidate_authors: Sequence[str],
    candidate_subtitle: str | None = None,
) -> float:
    """How well a candidate matches the (OCR) title and optional author, in [0, 1]."""
    full_title = (
        f"{candidate_title} {candidate_subtitle}" if candidate_subtitle else candidate_title
    )
    title = max(_title_score(query_title, candidate_title), _title_score(query_title, full_title))
    if not query_author or not _tokens(query_author):
        return round(title, 3)
    author = _author_score(query_author, candidate_authors)
    return round(TITLE_WEIGHT * title + (1 - TITLE_WEIGHT) * author, 3)
