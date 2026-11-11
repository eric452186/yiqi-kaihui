"""The language a speaker is actually speaking, as listeners see it ("翻譯自Z" on the
speaker's tile, and the 原文語言 shown next to the speaker's name in captions;
CLAUDE.md 語言規則).

Every target language has its own Gemini session, and each session detects the
input language on its own (`inputTranscription.languageCode`). They can disagree
and they can be wrong: in the 2026-11-11 hands-on test, for the same sentence the
session translating into English said "vi" (Vietnamese) while the one translating
into Korean said "en", so two listeners saw two different labels, one of them a
language nobody in the meeting spoke. So all sessions of one speaker share one
SpeakerLanguage:

- every detection is a vote (base code: "zh-Hant" -> "zh"); the language with the
  most votes in the last SOURCE_LANG_WINDOW_SEC wins (ties: keep the current one,
  then the speaker's own chosen language, then the most recent vote), so one stray
  detection does not flip the label and a real switch shows after a few seconds;
- when every person in the meeting chose a language (nobody chose 原文), only those
  languages count: other detections are ignored, and if nothing else was detected
  recently the language is unknown (listeners see "翻譯中" and no 原文語言).

Only the label depends on this; what Gemini translates does not.
"""

from __future__ import annotations

import time
from collections import Counter, deque
from collections.abc import Iterable

from config import SOURCE_LANG_WINDOW_SEC


def base_language(code: str | None) -> str | None:
    """ "zh-Hant" -> "zh", "pt-BR" -> "pt", "EN" -> "en"; None for blank values."""
    if not code:
        return None
    base = code.strip().replace("_", "-").split("-")[0].lower()
    return base or None


class SpeakerLanguage:
    def __init__(self, window_sec: float = SOURCE_LANG_WINDOW_SEC) -> None:
        self._window = window_sec
        self._votes: deque[tuple[float, str]] = deque()
        self._own: str | None = None
        self._allowed: frozenset[str] | None = None
        self.current: str | None = None

    def set_context(
        self,
        own_lang: str | None,
        meeting_langs: Iterable[str] | None,
        now: float | None = None,
    ) -> bool:
        """The speaker's own chosen language (None for 原文) and the languages chosen
        in the meeting (None when someone chose 原文: any language is possible).
        Returns True when `current` changed."""
        self._own = base_language(own_lang)
        if meeting_langs is None:
            self._allowed = None
        else:
            self._allowed = frozenset(
                base for base in map(base_language, meeting_langs) if base
            )
        return self._decide(time.monotonic() if now is None else now)

    def report(self, code: str | None, now: float | None = None) -> bool:
        """One detection from one of the speaker's sessions. Returns True when
        `current` changed."""
        base = base_language(code)
        if base is None:
            return False
        now = time.monotonic() if now is None else now
        self._votes.append((now, base))
        return self._decide(now)

    def _decide(self, now: float) -> bool:
        while self._votes and now - self._votes[0][0] > self._window:
            self._votes.popleft()
        if not self._votes:
            return False  # nothing said lately: keep showing the last language
        counts = Counter(
            base
            for _, base in self._votes
            if self._allowed is None or base in self._allowed
        )
        if not counts:
            chosen = None  # only languages nobody in the meeting speaks: unknown
        else:
            top = max(counts.values())
            leaders = {base for base, count in counts.items() if count == top}
            if self.current in leaders:
                chosen = self.current
            elif self._own in leaders:
                chosen = self._own
            else:
                chosen = next(
                    base for _, base in reversed(self._votes) if base in leaders
                )
        changed = chosen != self.current
        self.current = chosen
        return changed
