"""Caption segmentation for one translation session (the `lk.translation` text stream).

The frontend shows one caption segment per sentence (CLAUDE.md 介面規格 / 字幕區: pieces
of one sentence join on the same line, and `final` starts a new segment). Each text-stream
message carries `final`; this module decides when to set it.

Gemini Live Translate is a continuous stream: it never sends `turnComplete` (tested
2026-11-10 with 20 s of silence after speech), which is what the upstream example relied
on for `final`. Instead:

- an `outputTranscription` piece that ends a sentence (a full-width period, exclamation
  or question mark as in Chinese and Japanese, or . ! ? before a space or the end of the
  piece) is sent with final="true"; a piece that ends one sentence and starts the next
  is split in two;
- when the speaker pauses, Gemini keeps sending `outputTranscription` with no text (about
  1 s after the speech stops, then every 1-2 s); the first one after unfinished text sends
  an empty final marker, so a sentence without punctuation (e.g. Thai) still ends;
- `turnComplete` (if Gemini ever sends one) and the session closing do the same.

The detected source language comes from `inputTranscription.languageCode` (e.g. "zh",
"en", "ja") and is attached to every caption as `source_lang`.
"""

from __future__ import annotations

import re

# Full-width sentence ends used by Chinese and Japanese: ideographic full stop (U+3002),
# full-width exclamation mark (U+FF01) and question mark (U+FF1F). The full-width marks
# are intended here, so ruff's look-alike check (RUF001) is silenced on these lines.
_CJK_ENDS = "。！？"  # noqa: RUF001

# Closing quotes/brackets that stay with the sentence they close, e.g. 「はい。」 or "Yes.":
# ASCII " ' ) ], curly quotes (U+201D, U+2019), corner brackets (U+300D, U+300F),
# full-width parenthesis (U+FF09) and other CJK closing brackets (U+3011, U+300B, U+3009).
_CLOSERS = "\"')]”’」』）】》〉"  # noqa: RUF001
_CLOSE = f"[{re.escape(_CLOSERS)}]*"

_SENTENCE_END = re.compile(
    # Full-width marks: no space follows them, so they always end a sentence.
    f"[{_CJK_ENDS}]+{_CLOSE}"
    # Half-width . ! ? end a sentence only before whitespace or the end of the piece,
    # so "3.5" or "e.g" in the middle of a piece don't split.
    f"|[.!?]+{_CLOSE}(?=\\s|$)"
)


def split_sentences(text: str) -> list[tuple[str, bool]]:
    """Split one transcription piece into (text, ends_sentence) parts, in order.

    Text is kept exactly as Gemini sent it (English pieces start with a space, Chinese
    and Japanese ones don't), so the frontend can join the parts of a sentence as-is.
    """
    parts: list[tuple[str, bool]] = []
    start = 0
    for match in _SENTENCE_END.finditer(text):
        parts.append((text[start : match.end()], True))
        start = match.end()
    if start < len(text):
        parts.append((text[start:], False))
    return parts


def _has_words(text: str) -> bool:
    """Any letter or digit (CJK, kana, Thai, Latin...): not just spaces or punctuation."""
    return any(ch.isalnum() for ch in text)


class CaptionSegmenter:
    """Tracks one session's caption state: the detected source language, and whether
    the last caption sent was an unfinished sentence (an open segment on the frontend)."""

    def __init__(self) -> None:
        self.source_lang: str | None = None
        self._open = False

    def input_language(self, code: str | None) -> bool:
        """Record `inputTranscription.languageCode`; returns True when it changed."""
        code = (code or "").strip()
        if not code or code == self.source_lang:
            return False
        self.source_lang = code
        return True

    def output_text(self, text: str) -> list[tuple[str, bool]]:
        """Captions to send for one `outputTranscription` text: (text, final) pairs."""
        captions: list[tuple[str, bool]] = []
        for part, ends_sentence in split_sentences(text):
            # Don't start a new caption with only spaces or punctuation (e.g. a stray
            # "。" right after a finished sentence); inside an open one, keep everything.
            if not self._open and not _has_words(part):
                continue
            captions.append((part, ends_sentence))
            self._open = not ends_sentence
        return captions

    def pause(self) -> bool:
        """The speaker paused (or the turn/session ended): True when an empty final
        marker should be sent to finish the open caption."""
        if not self._open:
            return False
        self._open = False
        return True
