"""The speaker's detected language, shared by all of the speaker's sessions."""

from __future__ import annotations

from source_language import SpeakerLanguage, base_language


def test_base_language():
    assert base_language("zh-Hant") == "zh"
    assert base_language("pt-BR") == "pt"
    assert base_language("EN") == "en"
    assert base_language("zh_TW") == "zh"
    assert base_language(" ") is None
    assert base_language(None) is None


def test_the_language_detected_most_often_wins():
    lang = SpeakerLanguage()
    assert lang.report("zh", now=0.0) is True
    assert lang.current == "zh"
    lang.report("zh", now=0.5)
    lang.report("en", now=1.0)  # one stray detection does not flip the label
    assert lang.current == "zh"
    lang.report("en", now=1.5)  # a tie keeps the current language
    assert lang.current == "zh"
    assert lang.report("en", now=2.0) is True  # the speaker really switched
    assert lang.current == "en"


def test_old_detections_expire_but_the_last_language_stays():
    lang = SpeakerLanguage(window_sec=8.0)
    for t in range(4):
        lang.report("zh", now=float(t))
    lang.report("en", now=20.0)  # the Chinese detections are older than 8 s
    assert lang.current == "en"
    assert lang.report(None, now=40.0) is False  # nothing new: keep showing "en"
    assert lang.current == "en"


def test_the_hands_on_test_case_vietnamese_is_ignored():
    """2026-11-11: speaker chose 繁體中文, listeners English and Korean. For the same
    sentence the English session said "vi" and the Korean one said "en"."""
    lang = SpeakerLanguage()
    lang.set_context("zh-Hant", ["zh-Hant", "en", "ko"])
    lang.report("vi", now=0.0)  # nobody in the meeting chose Vietnamese
    lang.report("en", now=0.1)
    lang.report("vi", now=0.5)
    assert lang.current == "en"


def test_only_languages_nobody_chose_means_unknown():
    lang = SpeakerLanguage()
    lang.set_context("zh-Hant", ["zh-Hant", "en"])
    lang.report("zh", now=0.0)
    assert lang.current == "zh"
    lang.report("vi", now=20.0)
    lang.report("vi", now=20.5)
    assert lang.current is None  # listeners see 翻譯中, not a wrong language


def test_someone_chose_original_so_any_language_counts():
    lang = SpeakerLanguage()
    lang.set_context("zh-Hant", None)
    lang.report("vi", now=0.0)
    assert lang.current == "vi"


def test_a_tie_prefers_the_speakers_own_language():
    """When the current language is not among the leaders (here: unknown, after
    only a language nobody chose), the speaker's own language wins a tie."""
    lang = SpeakerLanguage()
    lang.set_context("ja", ["ja", "en"], now=0.0)
    lang.report("vi", now=0.0)
    assert lang.current is None
    lang.set_context("ja", None, now=0.1)  # someone switched to 原文: vi counts now
    assert lang.current == "vi"
    lang.report("en", now=0.2)
    lang.report("ja", now=0.3)  # vi, en, ja: one vote each, vi stays (current)
    assert lang.current == "vi"
    lang.set_context("ja", ["ja", "en"], now=0.4)  # vi drops out: en and ja tie
    assert lang.current == "ja"


def test_the_meeting_changing_recomputes_the_language():
    lang = SpeakerLanguage()
    lang.set_context("zh-Hant", None, now=0.0)  # someone chose 原文
    lang.report("vi", now=0.0)
    assert lang.current == "vi"
    # That person picked 英文: now Vietnamese is not a language of the meeting.
    assert lang.set_context("zh-Hant", ["zh-Hant", "en"], now=0.5) is True
    assert lang.current is None
