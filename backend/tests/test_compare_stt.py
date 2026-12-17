"""The speech-to-text scores (evals/compare_stt.py), on made-up transcripts."""

import pytest

from evals import compare_stt


def test_the_twenty_lines_are_read_from_the_doc():
    lines = compare_stt.expected_lines()
    assert len(lines) == 20
    assert lines["01"] == "Ramesh Babu ku due evlo?"


def test_word_error_rate():
    assert compare_stt.word_error_rate("half touch 20", "Half touch, 20.") == 0
    assert compare_stt.word_error_rate("half touch 20", "half touch 21") == pytest.approx(1 / 3)
    assert compare_stt.word_error_rate("half touch 20", "touch 20") == pytest.approx(1 / 3)


def test_numbers_and_key_words():
    said = "Anitha J ku Lakshmi Ring size 14, full touch 15.5, fineness 91.6."
    scores = compare_stt.score(said, "Anitha ku Lakshmi ring size 14 full touch 15.5 fitness 91.6")
    assert scores["numbers"] == 1
    # "fineness" was heard as "fitness".
    assert scores["key_words"] == pytest.approx(6 / 7)
