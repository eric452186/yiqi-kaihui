"""Unit tests for the TranslationRouter's pure demand-computation logic.

These do not exercise LiveKit connectivity or Gemini sessions; they verify that
the router computes the correct (speaker, target_lang) set given fake room
state (CLAUDE.md 語言規則).
"""

from __future__ import annotations

import sys
from pathlib import Path
from unittest.mock import MagicMock

import pytest
from livekit import rtc

# Make `src/` importable
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from config import NATIVE_LANG, PARTICIPANT_LANG_ATTR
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
    router = TranslationRouter(room=room, gemini_api_key="test-key")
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
    router = TranslationRouter(room=_fake_room([agent, human]), gemini_api_key="k")
    router.start()
    try:
        assert set(router._speaker_tracks) == {"human"}
    finally:
        await router.aclose()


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
