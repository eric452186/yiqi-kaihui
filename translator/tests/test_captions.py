"""Unit tests for caption segmentation (captions.py): when `final` is set and
which source language is attached (CLAUDE.md 階段 4 翻譯字幕)."""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

# Make `src/` importable
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from captions import CaptionSegmenter, split_sentences

# --- split_sentences -------------------------------------------------------------


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        # Japanese / Chinese: full-width punctuation ends a sentence, no spaces.
        ("皆さん、こんにちは。", [("皆さん、こんにちは。", True)]),
        ("今日は新製品", [("今日は新製品", False)]),
        ("合います。まず", [("合います。", True), ("まず", False)]),
        ("你好嗎？我很好！", [("你好嗎？", True), ("我很好！", True)]),  # noqa: RUF001
        ("真的嗎？」對", [("真的嗎？」", True), ("對", False)]),  # noqa: RUF001
        ("「はい。」と", [("「はい。」", True), ("と", False)]),
        ("。", [("。", True)]),
        # English: pieces keep their leading space; . ! ? end a sentence only before
        # whitespace or the end of the piece.
        (" for the new product.", [(" for the new product.", True)]),
        (
            "Good morning, everyone. Today we",
            [("Good morning, everyone.", True), (" Today we", False)],
        ),
        (" Really?! Yes.", [(" Really?!", True), (" Yes.", True)]),
        (' He said "yes." Then', [(' He said "yes."', True), (" Then", False)]),
        (" about 3.5 million", [(" about 3.5 million", False)]),
        (" version 2.0 is out", [(" version 2.0 is out", False)]),
        # Thai has no sentence punctuation: never split (a pause ends it instead).
        ("สวัสดีครับ วันนี้", [("สวัสดีครับ วันนี้", False)]),
        ("", []),
        (" ", [(" ", False)]),
    ],
)
def test_split_sentences(text, expected):
    assert split_sentences(text) == expected
    # Splitting never loses or changes text.
    assert "".join(part for part, _ in split_sentences(text)) == text


# --- CaptionSegmenter ------------------------------------------------------------


def test_sentence_pieces_join_until_punctuation():
    seg = CaptionSegmenter()
    assert seg.output_text("今日は新製品") == [("今日は新製品", False)]
    assert seg.output_text("の発売計画") == [("の発売計画", False)]
    assert seg.output_text("について話し合います。") == [
        ("について話し合います。", True)
    ]
    # The sentence already ended: a pause has nothing to finish.
    assert seg.pause() is False


def test_piece_ending_one_sentence_and_starting_the_next():
    seg = CaptionSegmenter()
    seg.output_text("計画について話し")
    assert seg.output_text("合います。まず") == [("合います。", True), ("まず", False)]
    assert seg.pause() is True


def test_pause_finishes_an_open_sentence_once():
    seg = CaptionSegmenter()
    seg.output_text("สวัสดีครับ")
    assert seg.pause() is True
    # Gemini keeps sending text-less transcriptions while the speaker is quiet.
    assert seg.pause() is False
    assert seg.pause() is False


def test_pause_before_any_text_does_nothing():
    assert CaptionSegmenter().pause() is False


def test_spaces_or_punctuation_do_not_start_a_caption():
    seg = CaptionSegmenter()
    assert seg.output_text("ください。") == [("ください。", True)]
    assert seg.output_text("。") == []
    assert seg.output_text(" ") == []
    assert seg.pause() is False


def test_spaces_inside_an_open_sentence_are_kept():
    seg = CaptionSegmenter()
    seg.output_text("Hello")
    assert seg.output_text(" ") == [(" ", False)]
    assert seg.output_text("world.") == [("world.", True)]


def test_input_language_tracks_the_detected_language():
    seg = CaptionSegmenter()
    assert seg.source_lang is None
    assert seg.input_language("zh") is True
    assert seg.input_language("zh") is False  # unchanged
    assert seg.input_language(None) is False  # missing keeps the last one
    assert seg.input_language(" ") is False
    assert seg.source_lang == "zh"
    assert seg.input_language("en") is True  # the speaker switched language
    assert seg.source_lang == "en"
