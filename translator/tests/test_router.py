"""Unit tests for the TranslationRouter's pure demand-computation logic.

These do not exercise LiveKit connectivity or Gemini sessions; they verify that
the router computes the correct (speaker, target_lang) set given fake room
state (CLAUDE.md 語言規則).
"""

from __future__ import annotations

import asyncio
from unittest.mock import MagicMock

import pytest
from livekit import rtc

import router as router_module
from config import NATIVE_LANG, PARTICIPANT_LANG_ATTR, TRANSLATOR_MARKER_ATTR
from router import TranslationRouter

_AUDIO_KIND = rtc.TrackKind.KIND_AUDIO
_HUMAN_KIND = rtc.ParticipantKind.PARTICIPANT_KIND_STANDARD
_AGENT_KIND = rtc.ParticipantKind.PARTICIPANT_KIND_AGENT


def _fake_participant(
    identity: str,
    lang: str | None,
    *,
    mic_muted: bool = False,
    agent: bool = False,
):
    p = MagicMock()
    p.identity = identity
    p.kind = _AGENT_KIND if agent else _HUMAN_KIND
    p.attributes = {PARTICIPANT_LANG_ATTR: lang} if lang else {}
    # one fake audio publication
    pub = MagicMock()
    pub.kind = _AUDIO_KIND
    pub.muted = mic_muted
    pub.track = MagicMock(spec=rtc.RemoteAudioTrack, name="track")
    p.track_publications = {"pub-sid": pub}
    return p


def _fake_room(participants):
    room = MagicMock()
    room.remote_participants = {p.identity: p for p in participants}
    return room


def _router_with(participants):
    room = _fake_room(participants)
    router = TranslationRouter(room=room)
    # Skip room.on() wiring; emulate "tracks already subscribed" for everyone
    # (agents included, so the tests prove the demand model itself skips them).
    for p in participants:
        for pub in p.track_publications.values():
            if pub.kind == _AUDIO_KIND and pub.track:
                router._speaker_tracks[p.identity] = pub.track
    return router


def test_no_listeners_means_no_sessions():
    """Empty room → nothing to translate."""
    router = _router_with([])
    assert router._compute_desired_sessions() == set()


def test_native_only_listener_no_sessions():
    """A listener with lang='none' implies they want native passthrough."""
    p1 = _fake_participant("alice", NATIVE_LANG)
    router = _router_with([p1])
    assert router._compute_desired_sessions() == set()


def test_same_language_pair_no_sessions():
    """Two German speakers, no other languages → no translation needed."""
    p1 = _fake_participant("p1", "de")
    p2 = _fake_participant("p2", "de")
    router = _router_with([p1, p2])
    assert router._compute_desired_sessions() == set()


def test_two_different_languages_creates_pair():
    """English speaker + Spanish speaker → 2 sessions (one each direction)."""
    p1 = _fake_participant("p1", "en")
    p2 = _fake_participant("p2", "es")
    router = _router_with([p1, p2])
    assert router._compute_desired_sessions() == {
        ("p1", "es"),
        ("p2", "en"),
    }


def test_grill_example_four_participants():
    """P1=en, P2=es, P3=de, P4=de. P3↔P4 stays native (same lang)."""
    p1 = _fake_participant("p1", "en")
    p2 = _fake_participant("p2", "es")
    p3 = _fake_participant("p3", "de")
    p4 = _fake_participant("p4", "de")
    router = _router_with([p1, p2, p3, p4])
    expected = {
        ("p1", "es"),
        ("p1", "de"),
        ("p2", "en"),
        ("p2", "de"),
        ("p3", "en"),
        ("p3", "es"),
        ("p4", "en"),
        ("p4", "es"),
    }
    assert router._compute_desired_sessions() == expected


def test_muted_speaker_does_not_produce_outgoing_sessions():
    """A speaker with muted mic isn't translated FROM, but their language still
    counts as listener demand."""
    p1 = _fake_participant("p1", "en", mic_muted=True)
    p2 = _fake_participant("p2", "es")
    router = _router_with([p1, p2])
    # p1 muted -> no ("p1", *) session. p2 unmuted -> ("p2", "en") to serve p1.
    assert router._compute_desired_sessions() == {("p2", "en")}


def test_all_speakers_muted_no_sessions():
    """Demand exists but nobody is speaking -> nothing to translate."""
    p1 = _fake_participant("p1", "en", mic_muted=True)
    p2 = _fake_participant("p2", "es", mic_muted=True)
    router = _router_with([p1, p2])
    assert router._compute_desired_sessions() == set()


def test_native_participant_adds_no_target_but_is_translated():
    """A participant with lang='none' doesn't add a target language, but when
    their mic is on they are translated into every language others want."""
    p1 = _fake_participant("p1", "en")
    p2 = _fake_participant("p2", "es")
    p3 = _fake_participant("p3", NATIVE_LANG)
    router = _router_with([p1, p2, p3])
    assert router._compute_desired_sessions() == {
        ("p1", "es"),
        ("p2", "en"),
        ("p3", "en"),
        ("p3", "es"),
    }


def test_native_speaker_translated_into_every_target():
    """CLAUDE.md 語言規則: listener X + speaker 'none' → AI voice in X."""
    speaker = _fake_participant("speaker", NATIVE_LANG)
    ja = _fake_participant("ja-listener", "ja", mic_muted=True)
    zh = _fake_participant("zh-listener", "zh-Hant", mic_muted=True)
    router = _router_with([speaker, ja, zh])
    assert router._compute_desired_sessions() == {
        ("speaker", "ja"),
        ("speaker", "zh-Hant"),
    }


@pytest.mark.parametrize("speaker_lang", [None, "", "xx", "zh", "pt"])
def test_unset_or_unknown_speaker_lang_is_treated_as_native(speaker_lang):
    """No lang attribute (default 'none') or a value outside 支援語言 behaves
    like 'none': the speaker is translated into every wanted language."""
    speaker = _fake_participant("speaker", speaker_lang)
    listener = _fake_participant("listener", "ja", mic_muted=True)
    router = _router_with([speaker, listener])
    assert router._compute_desired_sessions() == {("speaker", "ja")}


@pytest.mark.parametrize("listener_lang", ["xx", "zh", "pt", "EN", "none "])
def test_unknown_listener_lang_is_ignored(listener_lang):
    """Only supported languages count as demand, so a bad attribute can't open
    Gemini sessions."""
    speaker = _fake_participant("speaker", "en")
    listener = _fake_participant("listener", listener_lang, mic_muted=True)
    router = _router_with([speaker, listener])
    assert router._compute_desired_sessions() == set()


def test_agents_are_never_speakers_or_listeners():
    """Another agent's audio is already a translation (never re-translate it),
    and an agent's lang attribute is not listener demand."""
    agent = _fake_participant("agent-1", "ja", agent=True)
    human = _fake_participant("human", "en")
    router = _router_with([agent, human])
    assert router._compute_desired_sessions() == set()

    listener = _fake_participant("listener", "ja", mic_muted=True)
    router = _router_with([agent, human, listener])
    assert router._compute_desired_sessions() == {("human", "ja")}


async def test_backfill_skips_agent_tracks():
    agent = _fake_participant("agent-1", None, agent=True)
    human = _fake_participant("human", "en")
    router = TranslationRouter(room=_fake_room([agent, human]))
    router.start()
    try:
        assert set(router._speaker_tracks) == {"human"}
    finally:
        await router.aclose()


# --- Stage 5 -------------------------------------------------------------------


def _fake_session(track):
    session = MagicMock()
    session.speaker_track = track
    return session


def test_resubscribed_speaker_track_is_handed_to_running_sessions():
    """After a LiveKit reconnect the speaker's mic arrives as a new track object;
    sessions reading the old one would go silent."""
    speaker = _fake_participant("speaker", "zh-Hant")
    router = _router_with([speaker])
    old_track = router._speaker_tracks["speaker"]
    to_ja = _fake_session(old_track)
    to_en = _fake_session(old_track)
    other = _fake_session(MagicMock())
    router._sessions = {
        ("speaker", "ja"): to_ja,
        ("speaker", "en"): to_en,
        ("other", "ja"): other,
    }
    new_track = MagicMock(spec=rtc.RemoteAudioTrack)
    router._set_speaker_track("speaker", new_track)
    to_ja.update_track.assert_called_once_with(new_track)
    to_en.update_track.assert_called_once_with(new_track)
    other.update_track.assert_not_called()
    assert router._speaker_tracks["speaker"] is new_track


def _agent(identity: str, *, marked: bool = True):
    p = _fake_participant(identity, None, agent=True)
    p.attributes = {TRANSLATOR_MARKER_ATTR: "1"} if marked else {}
    return p


@pytest.mark.parametrize(
    "others,leaves",
    [
        ([_agent("AJ_aaa")], True),  # an older translator with a smaller identity
        ([_agent("AJ_zzz")], False),  # it will leave instead
        ([_agent("AJ_aaa", marked=False)], False),  # some other agent
        ([], False),
    ],
)
def test_second_translator_with_larger_identity_leaves(others, leaves):
    room = _fake_room([*others, _fake_participant("human", "ja")])
    room.local_participant.identity = "AJ_mmm"
    on_duplicate = MagicMock()
    router = TranslationRouter(room=room, on_duplicate=on_duplicate)
    router._check_duplicate_agents()
    router._check_duplicate_agents()  # only once
    assert on_duplicate.call_count == (1 if leaves else 0)


async def test_key_or_model_change_reconnects_every_session(monkeypatch):
    monkeypatch.setattr(router_module, "CONFIG_POLL_SEC", 0.01)
    fingerprints = iter(["a", "a", "b", "b", "b"])
    monkeypatch.setattr(
        router_module, "gemini_settings_fingerprint", lambda: next(fingerprints, "b")
    )
    router = _router_with([])
    session = MagicMock()
    router._sessions = {("speaker", "ja"): session}
    task = asyncio.create_task(router._watch_config())
    await asyncio.sleep(0.1)
    task.cancel()
    session.config_changed.assert_called_once()


def test_status_line_lists_sessions(caplog):
    router = _router_with([])
    session = MagicMock()
    session.state = "active"
    session.published = True
    session.stats.summary.return_value = {
        "links": 2,
        "go_aways": 1,
        "drops": 0,
        "fatal": 0,
        "latency_p50": 3.1,
    }
    router._sessions = {("speaker", "ja"): session}
    with caplog.at_level("INFO", logger="translator.router"):
        router.log_stats()
    text = caplog.text
    assert "agent status" in text
    assert "speaker -> ja: state=active published=True links=2 go_aways=1" in text


@pytest.mark.parametrize(
    "speaker_lang,listener_lang,expected_session",
    [
        ("en", "es", True),
        ("de", "de", False),
        ("fr", NATIVE_LANG, False),
        (NATIVE_LANG, "ja", True),
        ("zh-Hant", "ja", True),
        ("ja", "ja", False),
    ],
)
def test_single_pair(speaker_lang, listener_lang, expected_session):
    speaker = _fake_participant("speaker", speaker_lang)
    listener = _fake_participant("listener", listener_lang, mic_muted=True)
    router = _router_with([speaker, listener])
    sessions = router._compute_desired_sessions()
    if expected_session:
        assert sessions == {("speaker", listener_lang)}
    else:
        assert sessions == set()


# --- The detected source language, shared per speaker (2026-11-11) -----------------


def test_meeting_langs_are_the_languages_people_chose():
    people = [
        _fake_participant("alice", "zh-Hant"),
        _fake_participant("bob", "en"),
        _fake_participant("translator", None, agent=True),  # agents do not count
    ]
    assert sorted(_router_with(people)._meeting_langs()) == ["en", "zh-Hant"]
    people.append(_fake_participant("carol", NATIVE_LANG))  # 原文: anything goes
    assert _router_with(people)._meeting_langs() is None
    people[-1] = _fake_participant("carol", None)  # no language yet: same
    assert _router_with(people)._meeting_langs() is None


def test_a_speakers_sessions_share_one_language_without_strays():
    """The hands-on test: speaker 繁體中文, listeners English and Korean; the
    English session detected "vi", the Korean one "en". Both listeners must see the
    same label, and not Vietnamese."""
    router = _router_with(
        [
            _fake_participant("alice", "zh-Hant"),
            _fake_participant("bob", "en"),
            _fake_participant("carol", "ko"),
        ]
    )
    shared = router._speaker_language("alice")
    assert router._speaker_language("alice") is shared
    shared.report("vi", now=0.0)  # from alice -> en
    shared.report("en", now=0.1)  # from alice -> ko
    assert shared.current == "en"
    router._on_participant_left("alice")
    assert router._speaker_language("alice") is not shared


def test_the_language_context_follows_the_meeting():
    carol = _fake_participant("carol", "ko")
    router = _router_with([_fake_participant("alice", "zh-Hant"), carol])
    shared = router._speaker_language("alice")
    shared.report("vi")
    assert shared.current is None  # nobody chose Vietnamese
    carol.attributes = {PARTICIPANT_LANG_ATTR: NATIVE_LANG}  # carol picks 原文
    router._set_language_context("alice", shared)
    assert shared.current == "vi"
