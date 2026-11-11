"""The speaker's language as listeners see it: the speaker's own chosen language, or
(for a speaker on 原文) the detected one, shared by all of the speaker's sessions."""

from __future__ import annotations

from source_language import SpeakerLanguage, base_language


def test_base_language():
    assert base_language("zh-Hant") == "zh"
    assert base_language("pt-BR") == "pt"
    assert base_language("EN") == "en"
    assert base_language("zh_TW") == "zh"
    assert base_language(" ") is None
    assert base_language(None) is None


# --- A speaker who chose a language -------------------------------------------------


def test_a_chosen_language_wins_over_every_detection():
    """The hands-on tests (2026-11-11): the speaker chose 繁體中文 and spoke Chinese;
    one session detected "vi", another "en", for minutes. Listeners must see 中文."""
    lang = SpeakerLanguage()
    assert lang.set_own_language("zh-Hant", now=0.0) is True
    assert lang.current == "zh"  # known before the speaker says anything
    for t, wrong in enumerate(["vi", "en", "vi", "vi", "en", "vi"]):
        assert lang.report(wrong, now=float(t)) is False
        assert lang.current == "zh"


def test_changing_the_chosen_language_changes_the_label_at_once():
    lang = SpeakerLanguage()
    lang.set_own_language("zh-Hant", now=0.0)
    assert lang.set_own_language("en", now=1.0) is True
    assert lang.current == "en"
    assert lang.set_own_language("en", now=2.0) is False  # nothing changed


# --- A speaker on 原文: the detected language ---------------------------------------


def test_without_a_chosen_language_the_most_detected_language_wins():
    lang = SpeakerLanguage()
    assert lang.current is None
    assert lang.report("zh", now=0.0) is True
    assert lang.current == "zh"
    lang.report("zh", now=0.5)
    lang.report("en", now=1.0)  # one stray detection does not flip the label
    assert lang.current == "zh"
    lang.report("en", now=1.5)  # a tie keeps the current language
    assert lang.current == "zh"
    assert lang.report("en", now=2.0) is True  # the speaker really switched
    assert lang.current == "en"


def test_a_tie_between_other_languages_goes_to_the_most_recent():
    lang = SpeakerLanguage()
    lang.set_own_language("ko", now=0.0)
    lang.report("en", now=1.0)
    lang.report("ja", now=2.0)
    assert lang.current == "ko"
    # The speaker picks 原文: en and ja have one vote each and neither is the
    # current language, so the more recent one shows.
    lang.set_own_language(None, now=3.0)
    assert lang.current == "ja"
    lang.report("en", now=4.0)  # en now leads
    assert lang.current == "en"


def test_old_detections_expire_but_the_last_language_stays():
    lang = SpeakerLanguage(window_sec=8.0)
    for t in range(4):
        lang.report("zh", now=float(t))
    lang.report("en", now=20.0)  # the Chinese detections are older than 8 s
    assert lang.current == "en"
    assert lang.report(None, now=40.0) is False  # nothing new: keep showing "en"
    assert lang.current == "en"


def test_any_detected_language_can_show_for_a_speaker_on_original():
    """No chosen language means no better answer than what Gemini detected, even a
    language nobody in the meeting chose (the speaker may really speak it)."""
    lang = SpeakerLanguage()
    lang.set_own_language(None, now=0.0)
    lang.report("vi", now=0.0)
    assert lang.current == "vi"


# --- Switching between the two ------------------------------------------------------


def test_switching_to_original_uses_the_recent_detections():
    lang = SpeakerLanguage()
    lang.set_own_language("zh-Hant", now=0.0)
    lang.report("en", now=1.0)
    lang.report("en", now=2.0)
    assert lang.current == "zh"
    assert lang.set_own_language(None, now=3.0) is True  # the speaker picked 原文
    assert lang.current == "en"


def test_switching_to_original_without_recent_detections_keeps_the_label():
    lang = SpeakerLanguage()
    lang.set_own_language("zh-Hant", now=0.0)
    assert lang.set_own_language(None, now=60.0) is False
    assert lang.current == "zh"  # until something is detected
    lang.report("ja", now=61.0)
    assert lang.current == "ja"


def test_choosing_a_language_again_overrides_the_detected_one():
    lang = SpeakerLanguage()
    lang.report("vi", now=0.0)
    assert lang.current == "vi"
    assert lang.set_own_language("zh-Hans", now=1.0) is True
    assert lang.current == "zh"
