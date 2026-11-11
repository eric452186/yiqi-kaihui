"""The language a speaker is speaking, as listeners see it ("翻譯自Z" on the speaker's
tile, and the 原文語言 shown next to the speaker's name in captions; CLAUDE.md 語言規則).

Rule (2026-11-11, decided by the user after two hands-on tests):

- a speaker who chose a language: that language, whatever Gemini detects;
- a speaker on 原文 (no language chosen): the language Gemini detected most often in
  the last SOURCE_LANG_WINDOW_SEC, across all of the speaker's sessions.

Why detection alone is not used for everyone: every target language has its own
Gemini session and each detects the input language on its own
(`inputTranscription.languageCode`). With the user's real voice the detections were
often wrong and disagreed with each other: for the same Chinese sentence one session
said "vi" (Vietnamese) and another "en", and a session kept its wrong answer for
minutes. Listeners saw "翻譯自越南文"; when such detections were filtered out (only
languages chosen in the meeting counted, the first fix) they saw only "翻譯中".
A participant's `lang` is also "the language I usually speak" (CLAUDE.md), so it is
the better answer whenever there is one.

For 原文 speakers every detection is a vote (base code: "zh-Hant" -> "zh") and the
language with the most votes in the window wins (ties: keep the current one, then the
most recent vote), so one stray detection does not flip the label and all listeners
see the same language. The frontend applies the same rule to the tile label
(translationSourceLang() in src/lib/listening.ts).

Only the label depends on this; what Gemini translates does not.
"""

from __future__ import annotations

import time
from collections import Counter, deque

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
        self.current: str | None = None

    def set_own_language(self, own_lang: str | None, now: float | None = None) -> bool:
        """The speaker's own chosen language (None for 原文 or not set yet).
        Returns True when `current` changed."""
        self._own = base_language(own_lang)
        return self._decide(time.monotonic() if now is None else now)

    def report(self, code: str | None, now: float | None = None) -> bool:
        """One detection from one of the speaker's sessions. Returns True when
        `current` changed (never while the speaker has a chosen language)."""
        base = base_language(code)
        if base is None:
            return False
        now = time.monotonic() if now is None else now
        # Kept even while the speaker has a chosen language: if they switch to 原文
        # the recent detections count at once.
        self._votes.append((now, base))
        return self._decide(now)

    def _decide(self, now: float) -> bool:
        while self._votes and now - self._votes[0][0] > self._window:
            self._votes.popleft()
        if self._own is not None:
            chosen: str | None = self._own
        elif not self._votes:
            return False  # nothing detected lately: keep showing the last language
        else:
            counts = Counter(base for _, base in self._votes)
            top = max(counts.values())
            leaders = {base for base, count in counts.items() if count == top}
            if self.current in leaders:
                chosen = self.current
            else:
                chosen = next(
                    base for _, base in reversed(self._votes) if base in leaders
                )
        changed = chosen != self.current
        self.current = chosen
        return changed
