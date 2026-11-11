"""Unit tests for the Gemini session: setup (model code, translation config,
transcriptions, resumption), the lk.translation captions it publishes, and the
connection lifecycle of stage 5 (goAway switch, drops, errors) with fake Gemini
connections, a fake microphone and a fake room."""

from __future__ import annotations

import array
import asyncio
import base64
import itertools
import json
import time
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

import session as session_module
from config import NATIVE_LANG, SUPPORTED_LANGS, gemini_model
from gemini_link import GeminiError, parse_server_message
from metrics import MetricsSink
from session import GeminiSession, build_setup

DEFAULT_MODEL = "gemini-3.5-live-translate-preview"


def test_gemini_model_defaults_to_live_translate_preview():
    assert gemini_model() == DEFAULT_MODEL


@pytest.mark.parametrize("value", ["", "   "])
def test_blank_gemini_model_uses_default(monkeypatch, value):
    monkeypatch.setenv("GEMINI_MODEL", value)
    assert gemini_model() == DEFAULT_MODEL


def test_gemini_model_comes_from_env(monkeypatch):
    monkeypatch.setenv("GEMINI_MODEL", " gemini-4-live-translate ")
    assert gemini_model() == "gemini-4-live-translate"


def test_setup_payload_turns_on_echo_target_language():
    setup = build_setup("ja")["setup"]
    assert setup["model"] == f"models/{DEFAULT_MODEL}"
    assert setup["generationConfig"]["translationConfig"] == {
        "targetLanguageCode": "ja",
        "echoTargetLanguage": True,
    }
    # Unchanged from the upstream example.
    assert setup["generationConfig"]["responseModalities"] == ["AUDIO"]
    assert setup["outputAudioTranscription"] == {}
    assert setup["realtimeInputConfig"] == {
        "automaticActivityDetection": {"disabled": False}
    }


def test_setup_payload_turns_on_input_transcription_at_setup_level():
    """Stage 4: the detected source language comes from inputTranscription. It must
    be a setup field: inside generationConfig Gemini closes the socket (1007)."""
    setup = build_setup("ja")["setup"]
    assert setup["inputAudioTranscription"] == {}
    assert "inputAudioTranscription" not in setup["generationConfig"]
    assert "outputAudioTranscription" not in setup["generationConfig"]


def test_setup_payload_asks_for_resumption_and_compression():
    """Stage 5: resumption handles (a fresh session asks with {}) and a sliding
    context window so a session can run longer than 15 minutes."""
    fresh = build_setup("ja")["setup"]
    assert fresh["sessionResumption"] == {}
    assert fresh["contextWindowCompression"] == {"slidingWindow": {}}
    assert build_setup("ja", "handle-1")["setup"]["sessionResumption"] == {
        "handle": "handle-1"
    }


def test_setup_payload_uses_model_from_env(monkeypatch):
    monkeypatch.setenv("GEMINI_MODEL", "gemini-4-live-translate")
    setup = build_setup("zh-Hant")["setup"]
    assert setup["model"] == "models/gemini-4-live-translate"
    assert setup["generationConfig"]["translationConfig"]["targetLanguageCode"] == (
        "zh-Hant"
    )


def test_supported_langs_match_spec():
    """CLAUDE.md 支援語言 (Live Translate BCP-47 codes); the frontend checks
    that src/lib/translationLanguages.ts has the same list."""
    assert SUPPORTED_LANGS == (
        "zh-Hant",
        "zh-Hans",
        "en",
        "ja",
        "ko",
        "es",
        "fr",
        "de",
        "it",
        "pt-BR",
        "vi",
        "th",
        "id",
    )
    assert NATIVE_LANG not in SUPPORTED_LANGS


# --- Fakes ----------------------------------------------------------------------


class _FakeWriter:
    def __init__(self, sent: list[dict], header: dict) -> None:
        self._sent = sent
        self._header = header
        self._text = ""

    async def write(self, text: str) -> None:
        self._text += text

    async def aclose(self) -> None:
        self._sent.append({**self._header, "text": self._text})


class _FakeLocalParticipant:
    """Records every text stream and track (un)publish the session does."""

    def __init__(self) -> None:
        self.sent: list[dict] = []
        self.track_log: list[tuple[str, str]] = []
        self._n = 0

    async def stream_text(self, *, topic: str, sender_identity: str, attributes: dict):
        header = {"topic": topic, "sender": sender_identity, **attributes}
        return _FakeWriter(self.sent, header)

    async def publish_track(self, track, options):
        self._n += 1
        self.track_log.append(("publish", track.name))
        return SimpleNamespace(sid=f"TR_{self._n}")

    async def unpublish_track(self, sid):
        self.track_log.append(("unpublish", sid))

    @property
    def publishes(self) -> int:
        return sum(1 for action, _ in self.track_log if action == "publish")

    @property
    def unpublishes(self) -> int:
        return sum(1 for action, _ in self.track_log if action == "unpublish")


class FakeLink:
    """A Gemini connection the test drives: push() server messages, fail() it."""

    def __init__(self, label: str) -> None:
        self.label = label
        self.last_message_at = time.monotonic()
        self.sent: list[bytes] = []
        self.ended_stream = False
        self.closed = False
        self._queue: asyncio.Queue = asyncio.Queue()

    def push(self, message: dict) -> None:
        self._queue.put_nowait(("msg", message))

    def fail(self, error: Exception) -> None:
        self._queue.put_nowait(("err", error))

    async def send_audio(self, pcm: bytes) -> None:
        if self.closed:
            raise ConnectionError("closed")
        self.sent.append(pcm)

    async def end_audio_stream(self) -> None:
        self.ended_stream = True

    async def events(self):
        while True:
            kind, value = await self._queue.get()
            if kind == "end":
                return
            if kind == "err":
                raise value
            self.last_message_at = time.monotonic()
            yield parse_server_message(value)

    async def close(self) -> None:
        if not self.closed:
            self.closed = True
            self._queue.put_nowait(("end", None))


class FakeFactory:
    """Opens FakeLinks; `script` items: "ok", an Exception to raise, or an
    asyncio.Event to wait for before opening."""

    def __init__(self) -> None:
        self.calls: list[dict] = []
        self.call_times: list[float] = []
        self.links: list[FakeLink] = []
        self.script: list = []
        # While set, every call raises it (e.g. the quota refusing new connections).
        self.refuse: Exception | None = None

    async def __call__(self, *, api_key: str, setup: dict, label: str):
        self.calls.append({"api_key": api_key, "setup": setup["setup"], "label": label})
        self.call_times.append(time.monotonic())
        if self.refuse is not None:
            raise self.refuse
        outcome = self.script.pop(0) if self.script else "ok"
        if isinstance(outcome, asyncio.Event):
            await outcome.wait()
            outcome = "ok"
        if isinstance(outcome, Exception):
            raise outcome
        link = FakeLink(label)
        self.links.append(link)
        return link

    def handle_of(self, call: int):
        return self.calls[call]["setup"]["sessionResumption"].get("handle")


class FakeMic:
    def __init__(self) -> None:
        self.queue: asyncio.Queue = asyncio.Queue()

    def feed(self, *chunks: bytes) -> None:
        for chunk in chunks:
            self.queue.put_nowait(chunk)

    async def iterate(self):
        while True:
            chunk = await self.queue.get()
            if chunk is None:
                return
            yield chunk


def _chunk(amplitude: int, marker: int = 0) -> bytes:
    samples = array.array("h", [amplitude] * 1600)
    samples[0] = marker  # makes chunks distinguishable
    return samples.tobytes()


LOUD = _chunk(3000)
# Quiet mic audio; the marker makes it differ from the silence the session itself
# sends (session.SILENT_CHUNK, all zeros: keepalives, draining an old connection).
QUIET = _chunk(0, 1)

# Translated audio from Gemini (24 kHz): speech, and a 250 ms chunk of the digital
# silence Live Translate keeps sending while nobody speaks.
VOICE_1 = array.array("h", [2000] * 10).tobytes()
VOICE_2 = array.array("h", [-2500] * 10).tobytes()
SILENCE_250MS = bytes(12000)


def _audio(data: bytes) -> dict:
    return {
        "serverContent": {
            "modelTurn": {
                "parts": [{"inlineData": {"data": base64.b64encode(data).decode()}}]
            }
        }
    }


async def wait_until(condition, timeout: float = 3.0) -> None:
    deadline = time.monotonic() + timeout
    while not condition():
        if time.monotonic() > deadline:
            raise AssertionError("condition not met in time")
        await asyncio.sleep(0.01)


@pytest.fixture
def harness(monkeypatch):
    """A GeminiSession wired to fakes; returns (session, factory, mics, participant, played)."""
    monkeypatch.setattr(
        session_module, "make_audio_source", lambda: MagicMock(aclose=AsyncMock())
    )
    monkeypatch.setattr(
        session_module.rtc.LocalAudioTrack,
        "create_audio_track",
        staticmethod(lambda name, source: SimpleNamespace(name=name)),
    )
    played: list[bytes] = []

    async def push_pcm(_source, pcm):
        played.append(pcm)

    monkeypatch.setattr(session_module, "push_pcm_to_source", push_pcm)
    monkeypatch.setattr(session_module, "gemini_api_key", lambda: "test-key")
    mics: dict[object, FakeMic] = {}

    def iter_pcm(track):
        return mics.setdefault(track, FakeMic()).iterate()

    monkeypatch.setattr(session_module, "iter_pcm_for_gemini", iter_pcm)
    # Fast timings for tests.
    monkeypatch.setattr(session_module, "DRAIN_IDLE_SEC", 0.1)
    monkeypatch.setattr(session_module, "DRAIN_OPEN_IDLE_SEC", 0.1)
    monkeypatch.setattr(session_module, "DRAIN_AFTER_SPEECH_SEC", 0.1)
    monkeypatch.setattr(session_module, "GEMINI_RECONNECT_BACKOFF_SEC", [0.01])
    # The gate closes right after the tail, without waiting for Gemini to finish
    # speaking (the tests of that wait set their own timings).
    monkeypatch.setattr(session_module, "GATE_REPLY_IDLE_SEC", 0.0)
    monkeypatch.setattr(session_module, "GATE_REPLY_OPEN_IDLE_SEC", 0.0)
    monkeypatch.setattr(session_module, "GATE_REPLY_WAIT_SEC", 0.0)

    participant = _FakeLocalParticipant()
    room = MagicMock()
    room.name = "abc-defg-hij"
    room.local_participant = participant
    factory = FakeFactory()
    track = object()
    gemini = GeminiSession(
        room=room,
        speaker_identity="speaker-a",
        speaker_track=track,
        target_lang="ja",
        link_factory=factory,
    )
    mics[track] = FakeMic()
    yield SimpleNamespace(
        session=gemini,
        factory=factory,
        mic=mics[track],
        mics=mics,
        participant=participant,
        played=played,
    )


async def _started(h) -> FakeLink:
    await h.session.start()
    await wait_until(lambda: h.session.published)
    return h.factory.links[0]


# --- Captions published to lk.translation (stage 4) -------------------------------


async def _feed(gemini: GeminiSession, messages: list[dict]) -> None:
    for message in messages:
        await gemini._handle_event(parse_server_message(message))
    # Captions are queued for their own task (not started here): send them now.
    await gemini._flush_captions()


def _captions(sent: list[dict]) -> list[tuple[str, str, str | None]]:
    return [(c["text"], c["final"], c.get("source_lang")) for c in sent]


def _output(text: str | None) -> dict:
    transcription = {"languageCode": "ja"}
    if text is not None:
        transcription["text"] = text
    return {"serverContent": {"outputTranscription": transcription}}


def _input(text: str | None, language: str) -> dict:
    transcription = {"languageCode": language}
    if text is not None:
        transcription["text"] = text
    return {"serverContent": {"inputTranscription": transcription}}


async def test_captions_follow_sentences_pauses_and_the_detected_language(harness):
    """Message order recorded from Gemini Live Translate (zh speech -> ja, then the
    speaker switches to English); no turnComplete ever arrives. The language shown
    is the one detected most often lately (source_language.py), so it switches
    once English has been detected more often than Chinese."""
    await _feed(
        harness.session,
        [
            {"setupComplete": {}},
            _input("大家好,今天我們來", "zh"),
            _output("皆さん、こんにちは。"),
            {"serverContent": {}},
            _input("討論新產品", "zh"),
            _output("今日は新製品"),
            {"sessionResumptionUpdate": {"newHandle": "h", "resumable": True}},
            _output("の発売計画について話し"),
            _output("合います。まず"),
            _input(None, "zh"),
            _output(None),  # the speaker paused: finish "まず"
            _output(None),  # still quiet: nothing more
            _input(" Good morning,", "en"),
            _input(" everyone.", "en"),
            _input(" Let's begin", "en"),
            _input(None, "en"),
            _output("おはようございます。"),
        ],
    )
    sent = harness.participant.sent
    assert _captions(sent) == [
        ("皆さん、こんにちは。", "true", "zh"),
        ("今日は新製品", "false", "zh"),
        ("の発売計画について話し", "false", "zh"),
        ("合います。", "true", "zh"),
        ("まず", "false", "zh"),
        ("", "true", "zh"),
        ("おはようございます。", "true", "en"),
    ]
    for caption in sent:
        assert caption["topic"] == "lk.translation"
        assert caption["sender"] == "speaker-a"
        assert caption["source_identity"] == "speaker-a"
        assert caption["target_lang"] == "ja"


async def test_caption_without_detected_language_has_no_source_lang(harness):
    await _feed(harness.session, [_output("こんにちは。")])
    assert harness.participant.sent == [
        {
            "topic": "lk.translation",
            "sender": "speaker-a",
            "target_lang": "ja",
            "source_identity": "speaker-a",
            "final": "true",
            "text": "こんにちは。",
        }
    ]


async def test_turn_complete_finishes_an_open_caption(harness):
    await _feed(
        harness.session,
        [
            _output("今日は"),
            {"serverContent": {"turnComplete": True}},
            {"serverContent": {"turnComplete": True}},
        ],
    )
    assert _captions(harness.participant.sent) == [
        ("今日は", "false", None),
        ("", "true", None),
    ]


async def test_closing_the_session_finishes_an_open_caption(harness):
    await _feed(harness.session, [_input("今天", "zh"), _output("今日は")])
    await harness.session.aclose()
    assert _captions(harness.participant.sent) == [
        ("今日は", "false", "zh"),
        ("", "true", "zh"),
    ]


async def test_closing_after_a_finished_sentence_sends_nothing_more(harness):
    await _feed(harness.session, [_output("今日は。")])
    await harness.session.aclose()
    assert _captions(harness.participant.sent) == [("今日は。", "true", None)]


# --- Connection lifecycle (stage 5) -------------------------------------------------


async def test_track_is_published_only_after_gemini_setup(harness):
    gate = asyncio.Event()
    harness.factory.script = [gate]
    await harness.session.start()
    await asyncio.sleep(0.05)
    assert harness.participant.publishes == 0
    gate.set()
    await wait_until(lambda: harness.session.published)
    assert harness.participant.track_log == [("publish", "tx:speaker-a:ja")]
    assert harness.factory.calls[0]["api_key"] == "test-key"
    await harness.session.aclose()


async def test_audio_goes_to_gemini_in_order(harness):
    link = await _started(harness)
    chunks = [_chunk(3000, i) for i in range(5)]
    harness.mic.feed(*chunks)
    await wait_until(lambda: len(link.sent) == 5)
    assert link.sent == chunks
    await harness.session.aclose()


async def test_go_away_switches_at_a_pause_and_resumes_with_the_latest_handle(harness):
    h = harness
    link1 = await _started(h)
    link1.push({"sessionResumptionUpdate": {"newHandle": "h1", "resumable": True}})
    link1.push({"sessionResumptionUpdate": {"newHandle": "h2", "resumable": True}})
    h.mic.feed(LOUD, LOUD)
    await wait_until(lambda: len(link1.sent) == 2)

    link1.push({"goAway": {"timeLeft": "30s"}})
    await wait_until(lambda: len(h.factory.links) == 2)
    link2 = h.factory.links[1]
    assert h.factory.handle_of(1) == "h2"

    # Still speaking: input stays on the old connection until a pause.
    h.mic.feed(LOUD, LOUD, LOUD)
    await wait_until(lambda: len(link1.sent) == 5)
    assert link2.sent == []

    # Gemini of the new connection answers early; the old one is still translating.
    link2.push(_audio(VOICE_2))
    link1.push(_audio(VOICE_1))

    # Six quiet chunks (0.6 s): the sixth goes to the new connection.
    h.mic.feed(*[QUIET] * 6)
    await wait_until(lambda: len(link2.sent) == 1)
    from_mic = [chunk for chunk in link1.sent if chunk != session_module.SILENT_CHUNK]
    assert len(from_mic) == 10

    # The old connection drains and closes, then the new one's audio plays. While
    # it drains it gets silence, not audioStreamEnd: a connection whose input stops
    # holds back the end of its translation (measured 2026-11-11).
    await wait_until(lambda: link1.closed)
    assert session_module.SILENT_CHUNK in link1.sent
    assert not link1.ended_stream
    await wait_until(lambda: len(h.played) == 2)
    assert h.played == [VOICE_1, VOICE_2]

    stats = h.session.stats
    assert (stats.go_aways, stats.planned_switches, stats.resumed) == (1, 1, 1)
    assert h.participant.unpublishes == 0  # listeners never lost the track
    h.mic.feed(LOUD)
    await wait_until(lambda: len(link2.sent) == 2)
    await h.session.aclose()


async def test_go_away_switches_at_the_deadline_without_a_pause(harness, monkeypatch):
    monkeypatch.setattr(session_module, "GOAWAY_SAFETY_SEC", 0.0)
    h = harness
    link1 = await _started(h)
    link1.push({"goAway": {"timeLeft": "0.3s"}})
    await wait_until(lambda: len(h.factory.links) == 2)
    await wait_until(lambda: link1.closed, timeout=2)
    h.mic.feed(LOUD)
    await wait_until(lambda: len(h.factory.links[1].sent) == 1)
    assert h.session.stats.planned_switches == 1
    await h.session.aclose()


async def test_unexpected_drop_keeps_the_audio_and_resumes(harness):
    h = harness
    link1 = await _started(h)
    link1.push({"sessionResumptionUpdate": {"newHandle": "h1", "resumable": True}})
    h.mic.feed(LOUD)
    await wait_until(lambda: len(link1.sent) == 1)

    gate = asyncio.Event()
    h.factory.script = [gate]
    link1.fail(GeminiError("network", "connection lost"))
    await wait_until(lambda: len(h.factory.calls) == 2)

    spoken = [_chunk(3000, i) for i in range(1, 4)]
    h.mic.feed(*spoken)  # said while reconnecting
    await asyncio.sleep(0.05)
    gate.set()
    await wait_until(lambda: len(h.factory.links) == 2)
    link2 = h.factory.links[1]
    last = _chunk(3000, 9)
    h.mic.feed(last)
    await wait_until(lambda: len(link2.sent) == 4)
    assert link2.sent == [*spoken, last]
    assert h.factory.handle_of(1) == "h1"
    assert h.session.stats.unexpected_drops == 1
    assert h.participant.unpublishes == 0  # back within OUTAGE_UNPUBLISH_SEC
    await h.session.aclose()


async def test_long_outage_unpublishes_then_republishes(harness, monkeypatch):
    monkeypatch.setattr(session_module, "OUTAGE_UNPUBLISH_SEC", 0.15)
    h = harness
    link1 = await _started(h)
    h.factory.script = [GeminiError("network", "down")] * 30
    link1.fail(GeminiError("network", "down"))
    await wait_until(lambda: h.participant.unpublishes == 1)
    assert not h.session.published
    assert h.session.state == "reconnecting"
    h.factory.script = []
    await wait_until(lambda: h.session.published)
    assert h.participant.publishes == 2
    assert h.session.stats.outage_unpublishes == 1
    await h.session.aclose()


async def test_wrong_key_stops_translation_until_the_key_changes(harness, monkeypatch):
    monkeypatch.setattr(session_module, "FATAL_RETRY_SEC", 30.0)
    h = harness
    link1 = await _started(h)
    # The key in .env.local was changed to a wrong one (router -> config_changed).
    h.factory.script = [
        GeminiError("auth", "API key not valid. Please pass a valid API key.")
    ]
    h.session.config_changed()
    await wait_until(lambda: h.session.state == "suspended")
    assert link1.ended_stream and link1.closed
    assert not h.session.published
    assert h.participant.unpublishes == 1
    calls = len(h.factory.calls)
    await asyncio.sleep(0.2)
    assert len(h.factory.calls) == calls  # no quick retries

    # The key is fixed: translation comes back.
    h.session.config_changed()
    await wait_until(lambda: h.session.published)
    assert h.session.state == "active"
    assert h.session.stats.fatal_errors == 1
    await h.session.aclose()


async def test_quota_exhausted_retries_after_the_fatal_delay(
    harness, monkeypatch, tmp_path
):
    monkeypatch.setattr(session_module, "QUOTA_RETRY_SEC", [0.2])
    h = harness
    metrics_file = tmp_path / "metrics.jsonl"
    h.session._metrics = MetricsSink(str(metrics_file))
    h.factory.script = [
        GeminiError(
            "quota", "Resource has been exhausted (e.g. check quota).", code=1011
        )
    ]
    await h.session.start()
    await wait_until(lambda: h.session.state == "suspended")
    assert h.participant.publishes == 0  # never published a silent track
    await wait_until(lambda: h.session.published, timeout=2)
    assert len(h.factory.calls) == 2
    await h.session.aclose()
    # The metrics keep Gemini's own reason (the long-test report shows it).
    events = [json.loads(line) for line in metrics_file.read_text().splitlines()]
    fatal = next(event for event in events if event["event"] == "fatal")
    assert (fatal["kind"], fatal["code"]) == ("quota", 1011)
    assert "exhausted" in fatal["detail"]
    order = [
        e["event"] for e in events if e["event"] in ("fatal", "recovered", "published")
    ]
    assert order == ["fatal", "recovered", "published"]


async def test_unknown_handle_starts_a_fresh_session(harness):
    h = harness
    link1 = await _started(h)
    link1.push({"sessionResumptionUpdate": {"newHandle": "h1", "resumable": True}})
    await asyncio.sleep(0.05)
    h.factory.script = [
        GeminiError("session_not_found", "BidiGenerateContent session not found")
    ]
    link1.fail(GeminiError("network", "lost"))
    await wait_until(lambda: len(h.factory.links) == 2)
    assert h.factory.handle_of(1) == "h1"
    assert h.factory.handle_of(2) is None
    assert h.session.stats.resume_failed == 1
    await h.session.aclose()


async def test_silent_connection_is_replaced(harness, monkeypatch):
    monkeypatch.setattr(session_module, "GEMINI_IDLE_TIMEOUT_SEC", 0.3)
    h = harness
    link1 = await _started(h)
    for _ in range(12):  # keep sending; Gemini says nothing back
        h.mic.feed(LOUD)
        await asyncio.sleep(0.1)
    await wait_until(lambda: len(h.factory.links) == 2, timeout=3)
    assert link1.closed
    await h.session.aclose()


async def test_a_connection_waiting_for_its_first_audio_is_not_taken_for_dead(
    harness, monkeypatch
):
    """Gemini says nothing until it gets audio: a speaker who starts talking long
    after the connection opened (or after a switch) must not trigger a reconnect.
    Only silence from Gemini after the first audio counts."""
    monkeypatch.setattr(session_module, "GEMINI_IDLE_TIMEOUT_SEC", 1.5)
    h = harness
    link1 = await _started(h)
    await asyncio.sleep(2.0)  # the speaker is quiet; Gemini sends nothing
    for _ in range(12):  # 1.2 s of speech before Gemini's first answer
        h.mic.feed(LOUD)
        await asyncio.sleep(0.1)
    # (the watchdog looks at least once a second: the old one fired by now)
    link1.push(_audio(VOICE_1))
    await asyncio.sleep(0.2)
    assert len(h.factory.links) == 1 and not link1.closed
    assert h.session.stats.unexpected_drops == 0
    await h.session.aclose()


async def test_a_quiet_connection_gets_a_keepalive_before_gemini_closes_it(
    harness, monkeypatch
):
    """Gemini closes a connection that got no audio for 120 s, and a quiet speaker
    sends none: after GEMINI_KEEPALIVE_SEC without audio it gets 100 ms of
    silence. Gemini does not answer silence, so that is not "sending" for the
    no-message watchdog."""
    monkeypatch.setattr(session_module, "GEMINI_KEEPALIVE_SEC", 0.3)
    monkeypatch.setattr(session_module, "GEMINI_IDLE_TIMEOUT_SEC", 0.3)
    h = harness
    link = await _started(h)
    assert len(session_module.SILENT_CHUNK) == 3200  # 100 ms at 16 kHz
    await wait_until(lambda: len(link.sent) >= 2, timeout=4)
    assert set(link.sent) == {session_module.SILENT_CHUNK}
    await asyncio.sleep(1.2)  # Gemini stays silent: no reconnect
    assert len(h.factory.links) == 1 and not link.closed
    assert h.session.stats.keepalives >= 2
    await h.session.aclose()


async def test_no_keepalive_while_the_speaker_talks(harness, monkeypatch):
    monkeypatch.setattr(session_module, "GEMINI_KEEPALIVE_SEC", 0.5)
    h = harness
    link = await _started(h)
    for _ in range(12):
        h.mic.feed(LOUD)
        await asyncio.sleep(0.1)
    await wait_until(lambda: len(link.sent) == 12)
    assert set(link.sent) == {LOUD}
    assert h.session.stats.keepalives == 0
    await h.session.aclose()


async def test_an_inactivity_close_reconnects_without_unpublishing(harness):
    h = harness
    link1 = await _started(h)
    link1.fail(GeminiError("closed", "Session closed due to client inactivity."))
    await wait_until(lambda: len(h.factory.links) == 2)
    assert h.session.published
    assert h.participant.unpublishes == 0
    assert h.session.stats.fatal_errors == 0
    await h.session.aclose()


async def test_a_new_connection_that_got_only_the_quiet_tail_is_not_taken_for_dead(
    harness, monkeypatch
):
    """goAway switch at a pause: the new connection gets only the quiet end of
    the last sentence (and the end marker). Gemini does not answer silence, so
    that must not count as a dead connection (the paid-tier long test reconnected
    3 such connections 8 s after their switch)."""
    monkeypatch.setattr(session_module, "GEMINI_IDLE_TIMEOUT_SEC", 1.5)
    h = harness
    link1 = await _started(h)
    link1.push({"goAway": {"timeLeft": "30s"}})
    await wait_until(lambda: len(h.factory.links) == 2)
    link2 = h.factory.links[1]
    h.mic.feed(LOUD)  # the last words, to the old connection
    await wait_until(lambda: len(link1.sent) == 1)
    for _ in range(20):  # the pause and the rest of the tail, in real time
        h.mic.feed(QUIET)
        await asyncio.sleep(0.1)
    await wait_until(lambda: link2.ended_stream)  # the tail ended on the new one
    assert link2.sent and set(link2.sent) == {QUIET}
    await asyncio.sleep(2.5)  # Gemini says nothing on the new connection
    assert len(h.factory.links) == 2 and not link2.closed
    assert h.session.stats.unexpected_drops == 0
    await h.session.aclose()


async def test_speaking_again_after_a_long_quiet_spell_is_not_taken_for_dead(
    harness, monkeypatch
):
    """Even if Gemini went quiet while nobody spoke, speech after the pause gets a
    full timeout to be answered; a connection that stays silent then is replaced."""
    monkeypatch.setattr(session_module, "GEMINI_IDLE_TIMEOUT_SEC", 1.5)
    h = harness
    link1 = await _started(h)
    h.mic.feed(LOUD)
    await wait_until(lambda: len(link1.sent) == 1)
    link1.push(_audio(VOICE_1))
    await asyncio.sleep(2.0)  # quiet: nothing sent, Gemini sends nothing either
    for _ in range(12):  # speaking again; Gemini answers after 1.2 s
        h.mic.feed(LOUD)
        await asyncio.sleep(0.1)
    link1.push(_audio(VOICE_2))
    await asyncio.sleep(0.2)
    assert len(h.factory.links) == 1 and not link1.closed
    for _ in range(25):  # keeps speaking, Gemini never answers again: dead
        h.mic.feed(LOUD)
        await asyncio.sleep(0.1)
    await wait_until(lambda: len(h.factory.links) == 2, timeout=3)
    assert link1.closed
    await h.session.aclose()


async def test_new_speaker_track_is_read_after_update(harness):
    h = harness
    link = await _started(h)
    new_track = object()
    h.session.update_track(new_track)
    await asyncio.sleep(0.05)
    h.mics[new_track].feed(LOUD, LOUD)
    await wait_until(lambda: len(link.sent) == 2)
    assert h.session.speaker_track is new_track
    await h.session.aclose()


async def test_aclose_cleans_up(harness):
    h = harness
    link = await _started(h)
    tasks = [h.session._input_task, *h.session._tasks]
    await h.session.aclose()
    assert all(task.done() for task in tasks)
    assert link.closed
    assert not h.session.published
    assert h.participant.unpublishes == 1
    await h.session.aclose()  # idempotent
    assert h.participant.unpublishes == 1


async def test_latency_is_measured_from_speech_onset_to_translated_audio(harness):
    h = harness
    link = await _started(h)
    h.mic.feed(LOUD)
    await wait_until(lambda: len(link.sent) == 1)
    await asyncio.sleep(0.2)
    link.push(_audio(SILENCE_250MS))  # Gemini's silence does not end the wait
    await wait_until(lambda: len(h.played) == 1)
    assert list(h.session.stats.latency.samples) == []
    link.push(_audio(VOICE_1))
    await wait_until(lambda: len(h.played) == 2)
    samples = list(h.session.stats.latency.samples)
    assert len(samples) == 1
    assert 0.15 < samples[0] < 1.0
    await h.session.aclose()


async def test_a_pause_inside_a_translated_sentence_is_logged(harness, monkeypatch):
    """Diagnostic for "你聽…(a few seconds)…得到我嗎": translated audio of an
    unfinished sentence that stops for a while is counted; a pause after a
    finished sentence is normal and is not."""
    monkeypatch.setattr(session_module, "MID_SENTENCE_PAUSE_SEC", 0.3)

    def spoken(text: str, data: bytes) -> dict:
        message = _output(text)
        message["serverContent"].update(_audio(data)["serverContent"])
        return message

    h = harness
    link = await _started(h)
    link.push(spoken("你聽", VOICE_1))
    await wait_until(lambda: h.session.stats.captions_sent == 1)
    await asyncio.sleep(0.4)
    link.push(spoken("得到我嗎？", VOICE_2))  # noqa: RUF001
    await wait_until(lambda: h.session.stats.mid_sentence_pauses == 1)
    await asyncio.sleep(0.4)  # after the question mark the sentence is finished
    link.push(spoken("好的。", VOICE_1))
    await wait_until(lambda: h.session.stats.captions_sent == 3)
    assert h.session.stats.mid_sentence_pauses == 1
    await h.session.aclose()


async def test_the_pause_log_says_when_the_speaker_had_already_finished(
    harness, monkeypatch, caplog
):
    """The last words of a translation that come late, after the speaker stopped
    (the input is still flowing: the gate waits for Gemini), are told apart from a
    translation that stood still while the speaker kept talking."""
    monkeypatch.setattr(session_module, "MID_SENTENCE_PAUSE_SEC", 0.2)
    monkeypatch.setattr(session_module, "GATE_REPLY_WAIT_SEC", 5.0)
    monkeypatch.setattr(session_module, "GATE_REPLY_OPEN_IDLE_SEC", 5.0)
    h = harness
    link = await _started(h)
    with caplog.at_level("WARNING", logger="translator.session"):
        h.mic.feed(LOUD)
        await wait_until(lambda: len(link.sent) == 1)
        link.push(_output("来月どの都市で"))
        await wait_until(lambda: h.session.stats.captions_sent == 1)
        h.mic.feed(*[QUIET] * 15)  # the speaker stopped 1.5 s ago
        await asyncio.sleep(0.3)
        link.push(_output("発表会を開くかを決めます。"))
        await wait_until(lambda: h.session.stats.mid_sentence_pauses == 1)
    assert "the speaker had stopped talking 1.5s before" in caplog.text
    assert h.session.stats.held_back_endings == 0
    assert not link.ended_stream
    await h.session.aclose()


async def test_tokens_reported_by_gemini_are_added_up(harness):
    """usageMetadata is what the paid tier bills; the long test reports it."""
    h = harness
    link = await _started(h)
    usage = {"usageMetadata": {"promptTokenCount": 25, "responseTokenCount": 25}}
    link.push(usage)
    link.push(usage)
    link.push({**usage, **_audio(VOICE_1)})
    await wait_until(lambda: h.session.stats.tokens_in == 75)
    summary = h.session.stats.summary()
    assert (summary["tokens_in"], summary["tokens_out"]) == (75, 75)
    await h.session.aclose()


async def test_long_translated_silence_is_skipped_but_short_pauses_are_kept(harness):
    """Live Translate never stops sending audio: up to 1 s of silence in a row is
    played (pauses inside the translation), the rest is skipped so speech that
    queued up behind it plays at once."""
    h = harness
    link = await _started(h)
    link.push(_audio(VOICE_1))
    for _ in range(8):  # 2 s of silence
        link.push(_audio(SILENCE_250MS))
    link.push(_audio(VOICE_2))
    link.push(_audio(SILENCE_250MS))  # a short pause after speech is kept again
    await wait_until(lambda: len(h.played) == 7)
    assert h.played == [VOICE_1, *[SILENCE_250MS] * 4, VOICE_2, SILENCE_250MS]
    assert h.session.stats.silent_chunks_skipped == 4
    assert h.session.stats.audio_chunks_out == 7
    await h.session.aclose()


async def test_go_away_drain_ends_after_the_last_audible_audio_despite_silence(
    harness, monkeypatch
):
    """After audioStreamEnd the old connection keeps sending silence; it is closed
    DRAIN_IDLE_SEC after its last audible audio, not after DRAIN_MAX_SEC, so the
    new connection's translation does not wait behind it."""
    monkeypatch.setattr(session_module, "DRAIN_IDLE_SEC", 0.3)
    monkeypatch.setattr(session_module, "DRAIN_MAX_SEC", 5.0)
    h = harness
    link1 = await _started(h)
    h.mic.feed(LOUD)
    await wait_until(lambda: len(link1.sent) == 1)
    link1.push({"goAway": {"timeLeft": "30s"}})
    await wait_until(lambda: len(h.factory.links) == 2)
    link2 = h.factory.links[1]
    h.mic.feed(*[QUIET] * 6)
    await wait_until(lambda: len(link2.sent) == 1)  # input moved to the new one
    link1.push(_audio(VOICE_1))  # the end of what it heard

    async def keep_sending_silence():
        while not link1.closed:
            link1.push(_audio(SILENCE_250MS))
            await asyncio.sleep(0.05)

    silence = asyncio.create_task(keep_sending_silence())
    started = time.monotonic()
    await wait_until(lambda: link1.closed, timeout=3)
    assert time.monotonic() - started < 1.5
    await silence
    link2.push(_audio(VOICE_2))
    await wait_until(lambda: VOICE_2 in h.played)
    await h.session.aclose()


async def test_go_away_drain_waits_for_the_late_translation_of_the_last_words(
    harness, monkeypatch
):
    """The translation of the last words can come a few seconds after them (after
    a silent gap): the old connection stays open DRAIN_AFTER_SPEECH_SEC after the
    last speech it was sent, even when its output was silent meanwhile."""
    monkeypatch.setattr(session_module, "DRAIN_AFTER_SPEECH_SEC", 1.0)
    monkeypatch.setattr(session_module, "DRAIN_MAX_SEC", 5.0)
    h = harness
    link1 = await _started(h)
    link1.push({"goAway": {"timeLeft": "30s"}})
    await wait_until(lambda: len(h.factory.links) == 2)
    h.mic.feed(LOUD)  # the last words, still to the old connection
    await wait_until(lambda: len(link1.sent) == 1)
    last_words_at = time.monotonic()
    h.mic.feed(*[QUIET] * 6)
    await wait_until(lambda: len(h.factory.links[1].sent) == 1)  # switched
    link1.push(_audio(SILENCE_250MS))
    await asyncio.sleep(0.5)
    assert not link1.closed  # silent so far, but the translation is still coming
    link1.push(_audio(VOICE_1))
    await wait_until(lambda: VOICE_1 in h.played)
    await wait_until(lambda: link1.closed, timeout=3)
    assert time.monotonic() - last_words_at >= 1.0
    await h.session.aclose()


QUOTA = GeminiError("quota", "You exceeded your current quota", code=1011)


async def test_quota_errors_are_retried_sooner_then_less_often(harness, monkeypatch):
    """Per-minute quotas: 15 s, 30 s, then 60 s between tries (scaled down here)."""
    monkeypatch.setattr(session_module, "QUOTA_RETRY_SEC", [0.1, 0.2, 0.4])
    h = harness
    h.factory.script = [QUOTA, QUOTA, QUOTA]
    await h.session.start()
    await wait_until(lambda: h.session.published, timeout=3)
    times = h.factory.call_times
    gaps = [b - a for a, b in itertools.pairwise(times)]
    assert len(gaps) == 3
    assert 0.09 < gaps[0] < 0.19
    assert 0.19 < gaps[1] < 0.35
    assert 0.39 < gaps[2] < 0.6
    assert h.session.stats.fatal_errors == 3
    await h.session.aclose()


def test_only_quota_errors_use_the_short_retry(harness):
    session = harness.session
    session._suspended_kind = "auth"
    session._fatal_streak = 1
    assert session._retry_delay() == session_module.FATAL_RETRY_SEC
    session._suspended_kind = "quota"
    assert [
        (setattr(session, "_fatal_streak", n), session._retry_delay())[1]
        for n in (1, 2, 3, 4)
    ] == [15.0, 30.0, 60.0, 60.0]


async def test_go_away_retries_a_refused_next_connection(harness, monkeypatch):
    """The extra connection for the switch is refused once (quota), then opens."""
    monkeypatch.setattr(session_module, "SWITCH_RETRY_SEC", 0.05)
    h = harness
    link1 = await _started(h)
    h.factory.script = [QUOTA]
    link1.push({"goAway": {"timeLeft": "30s"}})
    await wait_until(lambda: len(h.factory.links) == 2)
    h.mic.feed(*[QUIET] * 6)
    await wait_until(lambda: link1.closed)
    assert h.session.stats.planned_switches == 1
    assert h.session.stats.reconnect_switches == 0
    assert h.session.state == "active"  # a refused extra connection is not fatal
    assert h.participant.unpublishes == 0
    await h.session.aclose()


async def test_go_away_without_a_next_connection_closes_the_old_one_at_a_pause(
    harness, monkeypatch
):
    """When the next connection never opens in time, the old one is closed by us at
    a pause (before the server aborts it with 1008), the audio in between is kept,
    and the session resumes on a new connection right after."""
    monkeypatch.setattr(session_module, "GOAWAY_SAFETY_SEC", 0.0)
    monkeypatch.setattr(session_module, "SWITCH_RETRY_SEC", 0.05)
    monkeypatch.setattr(session_module, "SWITCH_RECONNECT_LEAD_SEC", 0.6)
    monkeypatch.setattr(session_module, "RECONNECT_DRAIN_SEC", 0.3)
    h = harness
    link1 = await _started(h)
    link1.push({"sessionResumptionUpdate": {"newHandle": "h1", "resumable": True}})
    h.factory.refuse = QUOTA
    link1.push({"goAway": {"timeLeft": "2s"}})
    await wait_until(lambda: len(h.factory.calls) >= 2)
    h.mic.feed(*[QUIET] * 6)  # a pause
    await wait_until(lambda: h.session._input_run is None, timeout=3)
    h.factory.refuse = None  # the old connection is going away: room for a new one
    await wait_until(lambda: link1.closed, timeout=3)
    assert not link1.ended_stream  # it drained with silence instead
    spoken = [_chunk(3000, i) for i in range(1, 4)]
    h.mic.feed(*spoken)
    await wait_until(lambda: len(h.factory.links) == 2, timeout=3)
    link2 = h.factory.links[1]
    last = _chunk(3000, 9)
    h.mic.feed(last)
    await wait_until(lambda: last in link2.sent)
    assert link2.sent[-4:] == [*spoken, last]
    assert h.factory.handle_of(len(h.factory.calls) - 1) == "h1"
    stats = h.session.stats
    assert (stats.reconnect_switches, stats.planned_switches) == (1, 0)
    assert stats.unexpected_drops == 0  # we closed it; the server did not abort it
    assert stats.fatal_errors == 0  # refused extra connections are not fatal
    assert h.participant.unpublishes == 0
    await h.session.aclose()


# --- Only speech goes to Gemini (the gate, stage 5) ------------------------------


async def test_silence_is_not_sent_and_speech_starts_with_the_preroll(harness):
    h = harness
    link = await _started(h)
    quiet = [_chunk(0, i) for i in range(1, 9)]  # 0.8 s of silence
    h.mic.feed(*quiet)
    await asyncio.sleep(0.1)
    assert link.sent == []  # silence costs nothing
    loud = _chunk(3000, 99)
    h.mic.feed(loud)
    await wait_until(lambda: len(link.sent) == 6)
    # The 0.5 s before the first loud chunk goes too, so the first syllable is kept.
    assert link.sent == [*quiet[-5:], loud]
    assert h.session.stats.gate_opens == 1
    await h.session.aclose()


async def test_the_gate_closes_after_the_tail_with_audio_stream_end(harness):
    h = harness
    link = await _started(h)
    h.mic.feed(LOUD, *[QUIET] * 20)  # speech, then the 2 s tail
    await wait_until(lambda: link.ended_stream)
    assert len(link.sent) == 21
    h.mic.feed(*[_chunk(0, i) for i in range(1, 31)])  # 3 s of silence: not sent
    await asyncio.sleep(0.1)
    assert len(link.sent) == 21
    h.mic.feed(LOUD)  # speaking again: the last 0.5 s of silence + the speech
    await wait_until(lambda: len(link.sent) == 27)
    assert link.sent[-1] == LOUD
    assert link.sent[-6:-1] == [_chunk(0, i) for i in range(26, 31)]
    stats = h.session.stats
    assert stats.gate_opens == 2
    assert stats.audio_chunks_in == 52
    assert stats.audio_chunks_sent == 27
    assert stats.summary()["sent_ratio"] == round(27 / 52, 3)
    await h.session.aclose()


async def test_speech_that_ended_during_a_reconnect_gets_its_answer_before_the_stream_ends(
    harness, monkeypatch
):
    """The gate closed while there was no connection. When the kept speech goes out
    on the new connection the gate opens again, so Gemini keeps getting audio until
    it has spoken the translation; only then the stream ends."""
    monkeypatch.setattr(session_module, "GATE_REPLY_WAIT_SEC", 0.4)
    h = harness
    link1 = await _started(h)
    h.mic.feed(LOUD)
    await wait_until(lambda: len(link1.sent) == 1)
    gate = asyncio.Event()
    h.factory.script = [gate]
    link1.fail(GeminiError("network", "connection lost"))
    await wait_until(lambda: len(h.factory.calls) == 2)
    h.mic.feed(LOUD, *[QUIET] * 20)  # the speech ends while reconnecting
    await asyncio.sleep(0.1)
    gate.set()
    await wait_until(lambda: len(h.factory.links) == 2)
    link2 = h.factory.links[1]
    h.mic.feed(QUIET)  # any chunk: the kept audio goes out
    await wait_until(lambda: len(link2.sent) == 21)
    h.mic.feed(QUIET)  # still waiting for the translation: sent, no end marker
    await wait_until(lambda: len(link2.sent) == 22)
    assert not link2.ended_stream
    await asyncio.sleep(0.5)  # no translation came for GATE_REPLY_WAIT_SEC
    h.mic.feed(QUIET)
    await wait_until(lambda: link2.ended_stream)
    assert len(link2.sent) == 23
    await h.session.aclose()


# --- The gate waits for Gemini to finish speaking (2026-11-11) ---------------------


async def _feed_quiet_for(h, seconds: float) -> None:
    """Quiet mic audio in real time (a chunk every 20 ms, like a fast microphone)."""
    until = time.monotonic() + seconds
    while time.monotonic() < until:
        h.mic.feed(QUIET)
        await asyncio.sleep(0.02)


async def test_the_gate_stays_open_while_gemini_is_still_speaking(harness, monkeypatch):
    """The hands-on test heard translations stop halfway and go on seconds later:
    the input stopped 2 s after the speech while Gemini was still speaking, and
    Gemini holds back the rest until audio arrives again. So the (quiet) mic audio
    keeps going, and audioStreamEnd waits, until the translation has gone quiet."""
    monkeypatch.setattr(session_module, "GATE_REPLY_IDLE_SEC", 0.3)
    monkeypatch.setattr(session_module, "GATE_REPLY_WAIT_SEC", 5.0)
    h = harness
    link = await _started(h)
    h.mic.feed(LOUD, *[QUIET] * 20)  # speech, then the 2 s tail
    await wait_until(lambda: len(link.sent) == 21)
    assert not link.ended_stream  # the tail alone no longer closes the gate

    async def keep_translating():
        for _ in range(8):  # Gemini speaks the translation for another 0.4 s
            link.push(_audio(VOICE_1))
            await asyncio.sleep(0.05)

    speaking = asyncio.create_task(keep_translating())
    await _feed_quiet_for(h, 0.4)
    await speaking
    assert not link.ended_stream  # still speaking a moment ago
    sent_while_speaking = len(link.sent)
    assert sent_while_speaking > 21  # the quiet mic audio kept flowing meanwhile
    await _feed_quiet_for(h, 0.5)  # the translation has been quiet for 0.3 s
    await wait_until(lambda: link.ended_stream)
    assert h.session.stats.stream_ends == 1
    count = len(link.sent)
    h.mic.feed(*[QUIET] * 5)  # after that, silence is not sent
    await asyncio.sleep(0.1)
    assert len(link.sent) == count
    await h.session.aclose()


async def test_the_gate_waits_for_a_translation_that_has_not_started(
    harness, monkeypatch
):
    """A short phrase: its translation starts about 2 s after it. The stream must
    not end just before (Gemini then splits the translation); without any
    translation (a noise) it ends GATE_REPLY_WAIT_SEC after the sound."""
    monkeypatch.setattr(session_module, "GATE_REPLY_IDLE_SEC", 0.2)
    monkeypatch.setattr(session_module, "GATE_REPLY_WAIT_SEC", 0.5)
    h = harness
    link = await _started(h)
    h.mic.feed(LOUD, *[QUIET] * 20)
    await wait_until(lambda: len(link.sent) == 21)
    await _feed_quiet_for(h, 0.25)
    assert not link.ended_stream  # no translation yet, but it may still come
    await _feed_quiet_for(h, 0.4)
    await wait_until(lambda: link.ended_stream)  # nothing came: it was a noise
    await h.session.aclose()


async def test_the_gate_closes_after_the_longest_tail_even_if_gemini_keeps_speaking(
    harness, monkeypatch
):
    monkeypatch.setattr(session_module, "GATE_REPLY_IDLE_SEC", 5.0)
    monkeypatch.setattr(session_module, "GATE_REPLY_WAIT_SEC", 5.0)
    monkeypatch.setattr(session_module, "GATE_MAX_TAIL_SEC", 0.4)
    h = harness
    link = await _started(h)
    h.mic.feed(LOUD, *[QUIET] * 20)
    await wait_until(lambda: len(link.sent) == 21)

    async def never_stop():
        while not link.ended_stream:
            link.push(_audio(VOICE_1))
            await asyncio.sleep(0.05)

    speaking = asyncio.create_task(never_stop())
    await _feed_quiet_for(h, 0.6)
    await wait_until(lambda: link.ended_stream)
    await speaking
    await h.session.aclose()


async def test_speaking_again_keeps_the_gate_open_without_ending_the_stream(
    harness, monkeypatch
):
    monkeypatch.setattr(session_module, "GATE_REPLY_IDLE_SEC", 0.2)
    monkeypatch.setattr(session_module, "GATE_REPLY_WAIT_SEC", 0.3)
    h = harness
    link = await _started(h)
    h.mic.feed(LOUD, *[QUIET] * 25, LOUD)  # a 2.5 s pause, then more speech
    await wait_until(lambda: len(link.sent) == 27)
    assert not link.ended_stream
    assert h.session.stats.gate_opens == 1
    await h.session.aclose()


# --- Captions never hold up the audio; diagnostics (2026-11-11) --------------------


async def test_audio_is_not_held_up_by_a_slow_caption(harness):
    """Captions have their own task: a text stream that is slow to send (a busy
    data channel) must not delay the translated audio behind it."""
    h = harness
    release = asyncio.Event()
    send_caption = h.participant.stream_text

    async def slow_stream_text(**kwargs):
        await release.wait()
        return await send_caption(**kwargs)

    h.participant.stream_text = slow_stream_text
    link = await _started(h)
    message = _output("こんにちは。")
    message["serverContent"].update(_audio(VOICE_1)["serverContent"])
    link.push(message)
    link.push(_audio(VOICE_2))
    await wait_until(lambda: h.played == [VOICE_1, VOICE_2])
    assert h.participant.sent == []  # the caption is still on its way
    release.set()
    await wait_until(lambda: len(h.participant.sent) == 1)
    assert h.participant.sent[0]["text"] == "こんにちは。"
    await h.session.aclose()


async def test_captions_keep_their_order(harness):
    h = harness
    link = await _started(h)
    for text in ["一、", "二、", "三。", "四。"]:
        link.push(_output(text))
    await wait_until(lambda: len(h.participant.sent) == 4)
    assert [c["text"] for c in h.participant.sent] == ["一、", "二、", "三。", "四。"]
    assert [c["final"] for c in h.participant.sent] == [
        "false",
        "false",
        "true",
        "true",
    ]
    await h.session.aclose()


async def test_a_mid_sentence_pause_is_counted_even_with_an_empty_transcription_between(
    harness, monkeypatch
):
    """Gemini sends transcriptions without text while it has nothing to say. They
    finish the caption, but must not hide that the translation stopped halfway."""
    monkeypatch.setattr(session_module, "MID_SENTENCE_PAUSE_SEC", 0.3)
    h = harness
    link = await _started(h)
    link.push(_output("你聽"))
    await wait_until(lambda: h.session.stats.captions_sent == 1)
    link.push(_output(None))  # an empty transcription: the caption is finished
    await asyncio.sleep(0.4)
    link.push(_output("得到我嗎？"))  # noqa: RUF001
    await wait_until(lambda: h.session.stats.mid_sentence_pauses == 1)
    await h.session.aclose()


async def test_a_lagging_output_pump_is_measured(harness):
    """Translated audio handed to LiveKit long after Gemini sent it (a slow send or
    a burst): the worst case is kept for the status line."""
    h = harness
    await _started(h)
    event = parse_server_message(_audio(VOICE_1))
    event.received_at = time.monotonic() - 2.0
    await h.session._handle_event(event)
    assert 2.0 <= h.session.stats.max_output_lag < 3.0
    silent = parse_server_message(_audio(SILENCE_250MS))
    silent.received_at = time.monotonic() - 9.0  # silence does not count
    await h.session._handle_event(silent)
    assert h.session.stats.max_output_lag < 3.0
    assert h.session.stats.summary()["max_output_lag"] >= 2.0
    await h.session.aclose()


async def test_diagnostic_warnings_are_rate_limited(harness, caplog):
    h = harness
    with caplog.at_level("WARNING", logger="translator.session"):
        h.session._warn("slow_audio_send", "sending audio to Gemini took %.1fs", 0.7)
        h.session._warn("slow_audio_send", "sending audio to Gemini took %.1fs", 0.9)
        h.session._warn("output_lag", "translated audio is going out %.1fs late", 2.0)
    messages = [record.getMessage() for record in caplog.records]
    assert messages == [
        "speaker->ja: sending audio to Gemini took 0.7s",
        "speaker->ja: translated audio is going out 2.0s late",
    ]


async def test_the_pause_log_tells_a_speakers_own_pause_from_a_stalled_translation(
    harness, monkeypatch, caplog
):
    """Did the speaker stop and start again around the pause, or did they keep
    talking while the translation stood still? The log line says which. The quiet
    before the speaker's first words is not a pause."""
    monkeypatch.setattr(session_module, "MID_SENTENCE_PAUSE_SEC", 0.2)
    monkeypatch.setattr(session_module, "SPEAKER_PAUSE_LOOKBACK_SEC", 0.1)
    h = harness
    link = await _started(h)
    with caplog.at_level("INFO", logger="translator.session"):
        # 1. After a quiet spell the speaker talks without a break; the translation
        #    stops for a moment.
        h.mic.feed(*[QUIET] * 12, LOUD, LOUD)
        await wait_until(lambda: len(link.sent) == 7)  # pre-roll + the speech
        await asyncio.sleep(0.3)
        link.push(_output("今日は"))
        await wait_until(lambda: h.session.stats.captions_sent == 1)
        await asyncio.sleep(0.3)
        h.mic.feed(LOUD)
        link.push(_output("会議です。"))
        await wait_until(lambda: h.session.stats.mid_sentence_pauses == 1)
        # 2. The speaker pauses for 1.5 s in the middle of the next sentence.
        link.push(_output("次に"))
        await wait_until(lambda: h.session.stats.captions_sent == 3)
        h.mic.feed(*[QUIET] * 15, LOUD)
        await asyncio.sleep(0.3)
        link.push(_output("売上を見ます。"))
        await wait_until(lambda: h.session.stats.mid_sentence_pauses == 2)
    pauses = [
        r.getMessage() for r in caplog.records if "translation paused" in r.getMessage()
    ]
    assert len(pauses) == 2
    assert "the speaker kept talking" in pauses[0]
    assert "the speaker had paused 1.5s" in pauses[1]
    levels = [
        r.levelname for r in caplog.records if "translation paused" in r.getMessage()
    ]
    assert levels == [
        "WARNING",
        "INFO",
    ]  # a speaker's own pause is nothing to warn about
    assert h.session.stats.held_back_endings == 0
    await h.session.aclose()


async def _switch_after(h, last_text: str) -> None:
    """A goAway switch at a pause; the old connection's last translated text is
    `last_text`."""
    link1 = h.factory.links[0]
    h.mic.feed(LOUD)
    await wait_until(lambda: len(link1.sent) == 1)
    link1.push({"goAway": {"timeLeft": "30s"}})
    await wait_until(lambda: len(h.factory.links) == 2)
    h.mic.feed(*[QUIET] * 6)
    await wait_until(lambda: len(h.factory.links[1].sent) == 1)  # switched
    link1.push(_output(last_text))
    await wait_until(lambda: link1.closed, timeout=3)


async def test_a_switch_that_let_the_old_connection_finish_its_sentence(harness):
    """The old connection drains with silence until it has translated what it
    heard: its last text ends the sentence."""
    h = harness
    await _started(h)
    await _switch_after(h, "発表会を開きます。")
    assert h.session.stats.planned_switches == 1
    assert h.session.stats.switches_mid_sentence == 0
    await h.session.aclose()


async def test_a_switch_that_cut_the_old_connection_mid_sentence_is_counted(
    harness, monkeypatch
):
    """If the old connection is closed while it is still in the middle of a
    sentence (what the old audioStreamEnd-at-the-switch did, measured 2026-11-11;
    now only when the drain runs out of time), the long test report shows it."""
    monkeypatch.setattr(session_module, "DRAIN_OPEN_IDLE_SEC", 5.0)
    monkeypatch.setattr(session_module, "DRAIN_MAX_SEC", 0.4)
    h = harness
    await _started(h)
    await _switch_after(h, "来月どの都市で")
    assert h.session.stats.switches_mid_sentence == 1
    assert h.session.stats.summary()["switches_mid_sentence"] == 1
    assert h.session.stats.open_endings == 0
    await h.session.aclose()


async def test_a_switch_from_a_connection_that_went_quiet_without_a_full_stop(harness):
    """The old connection went quiet and stayed quiet, its last text just has no
    sentence end (3-minute test, 2026-11-11: a Chinese->English translation ended
    every turn like that). It was not cut off: an open ending."""
    h = harness
    await _started(h)
    await _switch_after(h, " in next month")
    assert h.session.stats.planned_switches == 1
    assert h.session.stats.switches_mid_sentence == 0
    assert h.session.stats.open_endings == 1
    assert h.session.stats.summary()["open_endings"] == 1
    await h.session.aclose()


# --- Gemini pauses in the middle of a sentence too (the 12-minute test) -------------


async def test_the_gate_waits_longer_while_the_translated_sentence_is_unfinished(
    harness, monkeypatch
):
    """Gemini paused 1.75-2.0 s in the middle of a sentence four times in a
    12-minute test. Such a pause right after the speech must not close the gate
    (the rest of the sentence would be held back): while the last text left the
    sentence unfinished, the translation is only done after a longer quiet."""
    monkeypatch.setattr(session_module, "GATE_REPLY_IDLE_SEC", 0.1)
    monkeypatch.setattr(session_module, "GATE_REPLY_OPEN_IDLE_SEC", 0.7)
    monkeypatch.setattr(session_module, "GATE_REPLY_WAIT_SEC", 5.0)
    h = harness
    link = await _started(h)
    h.mic.feed(LOUD, *[QUIET] * 20)
    await wait_until(lambda: len(link.sent) == 21)
    unfinished = _output("来月どの都市で")
    unfinished["serverContent"].update(_audio(VOICE_1)["serverContent"])
    link.push(unfinished)
    await wait_until(lambda: h.played == [VOICE_1])
    await _feed_quiet_for(h, 0.4)  # quiet for longer than GATE_REPLY_IDLE_SEC
    assert not link.ended_stream  # ... but the sentence is not finished
    finished = _output("発表会を開くかを決めます。")
    finished["serverContent"].update(_audio(VOICE_2)["serverContent"])
    link.push(finished)
    await wait_until(lambda: h.played == [VOICE_1, VOICE_2])
    await _feed_quiet_for(h, 0.3)
    await wait_until(lambda: link.ended_stream)  # the short quiet is enough now
    assert h.session.stats.held_back_endings == 0
    await h.session.aclose()


async def test_an_unfinished_sentence_still_lets_the_gate_close_after_the_longer_quiet(
    harness, monkeypatch
):
    monkeypatch.setattr(session_module, "GATE_REPLY_IDLE_SEC", 0.1)
    monkeypatch.setattr(session_module, "GATE_REPLY_OPEN_IDLE_SEC", 0.4)
    monkeypatch.setattr(session_module, "GATE_REPLY_WAIT_SEC", 5.0)
    h = harness
    link = await _started(h)
    h.mic.feed(LOUD, *[QUIET] * 20)
    await wait_until(lambda: len(link.sent) == 21)
    unfinished = _output("ええと")  # the speaker trailed off: no end of sentence
    unfinished["serverContent"].update(_audio(VOICE_1)["serverContent"])
    link.push(unfinished)
    await wait_until(lambda: h.played == [VOICE_1])
    await _feed_quiet_for(h, 0.7)
    await wait_until(lambda: link.ended_stream)
    await h.session.aclose()


async def test_a_replaced_connection_with_an_unfinished_sentence_gets_more_time(
    harness, monkeypatch
):
    """goAway switch: the old connection paused in the middle of a sentence. It is
    not closed after the short quiet; the rest of the sentence still plays."""
    monkeypatch.setattr(session_module, "DRAIN_IDLE_SEC", 0.1)
    monkeypatch.setattr(session_module, "DRAIN_OPEN_IDLE_SEC", 1.0)
    monkeypatch.setattr(session_module, "DRAIN_MAX_SEC", 5.0)
    h = harness
    link1 = await _started(h)
    h.mic.feed(LOUD)
    await wait_until(lambda: len(link1.sent) == 1)
    link1.push({"goAway": {"timeLeft": "30s"}})
    await wait_until(lambda: len(h.factory.links) == 2)
    h.mic.feed(*[QUIET] * 6)
    await wait_until(lambda: len(h.factory.links[1].sent) == 1)  # switched
    unfinished = _output("来月どの都市で")
    unfinished["serverContent"].update(_audio(VOICE_1)["serverContent"])
    link1.push(unfinished)
    await asyncio.sleep(0.5)  # Gemini pauses in the middle of the sentence
    assert not link1.closed
    finished = _output("発表会を開くかを決めます。")
    finished["serverContent"].update(_audio(VOICE_2)["serverContent"])
    link1.push(finished)
    await wait_until(lambda: link1.closed, timeout=3)
    assert h.played == [VOICE_1, VOICE_2]
    assert h.session.stats.switches_mid_sentence == 0
    await h.session.aclose()


# --- Held back, or just no full stop? (the 3-minute test, 2026-11-11) ----------------


async def test_an_ending_gemini_was_still_saying_when_the_input_stopped_is_held_back(
    harness, monkeypatch, caplog
):
    """What the user heard on 2026-11-11: the input stopped while Gemini was still
    translating - text of an unfinished sentence still arrived after audioStreamEnd
    - and the rest came only when the speaker made a sound again. The gate now
    prevents it; if it ever happens the log says so."""
    monkeypatch.setattr(session_module, "MID_SENTENCE_PAUSE_SEC", 0.2)
    h = harness
    link = await _started(h)
    h.mic.feed(LOUD, *[QUIET] * 20)  # the gate closes (this fixture does not wait)
    await wait_until(lambda: link.ended_stream)
    link.push(_output("来月どの都市で"))  # ... but Gemini was not done: unfinished
    await wait_until(lambda: h.session.stats.captions_sent == 1)
    await asyncio.sleep(0.3)
    with caplog.at_level("WARNING", logger="translator.session"):
        h.mic.feed(LOUD)  # the speaker makes a sound again
        await wait_until(lambda: len(link.sent) == 22)
        link.push(_output("発表会を開くかを決めます。"))
        await wait_until(lambda: h.session.stats.mid_sentence_pauses == 1)
    assert h.session.stats.held_back_endings == 1
    assert h.session.stats.summary()["held_back_endings"] == 1
    assert "the input to Gemini had stopped" in caplog.text
    assert "while Gemini was still translating" in caplog.text
    await h.session.aclose()


async def test_a_translation_without_a_full_stop_is_not_a_pause(
    harness, monkeypatch, caplog
):
    """The 3-minute test: a Chinese->English translation ended every turn without
    a full stop. Gemini went quiet, the input stopped, and 40 s later the
    speaker's next turn began: its first words are a new sentence, not the end of
    a sentence that was held back (the listener heard them after the usual delay)."""
    monkeypatch.setattr(session_module, "MID_SENTENCE_PAUSE_SEC", 0.2)
    h = harness
    link = await _started(h)
    with caplog.at_level("INFO", logger="translator.session"):
        h.mic.feed(LOUD)
        await wait_until(lambda: len(link.sent) == 1)
        link.push(_output(" hold the launch events in next month"))  # no full stop
        await wait_until(lambda: h.session.stats.captions_sent == 1)
        h.mic.feed(*[QUIET] * 20)  # Gemini is quiet: the gate closes
        await wait_until(lambda: link.ended_stream)
        await asyncio.sleep(0.3)
        h.mic.feed(LOUD)  # the next turn
        await wait_until(lambda: len(link.sent) == 22)
        link.push(_output(" Everyone,"))
        await wait_until(lambda: h.session.stats.captions_sent == 2)
    assert h.session.stats.mid_sentence_pauses == 0
    assert h.session.stats.held_back_endings == 0
    assert h.session.stats.open_endings == 1
    assert "went quiet without ending its sentence" in caplog.text
    assert "translation paused" not in caplog.text
    await h.session.aclose()


async def test_the_rest_of_a_sentence_that_comes_without_new_speech_is_held_back(
    harness, monkeypatch, caplog
):
    """Gemini went quiet in the middle of a sentence for so long that the input
    was stopped, and then went on although the speaker said nothing new: the
    listener heard the sentence stop and go on, so it counts."""
    monkeypatch.setattr(session_module, "MID_SENTENCE_PAUSE_SEC", 0.2)
    h = harness
    link = await _started(h)
    h.mic.feed(LOUD)
    await wait_until(lambda: len(link.sent) == 1)
    link.push(_output("来月どの都市で"))
    await wait_until(lambda: h.session.stats.captions_sent == 1)
    h.mic.feed(*[QUIET] * 20)
    await wait_until(lambda: link.ended_stream)
    await asyncio.sleep(0.3)
    with caplog.at_level("WARNING", logger="translator.session"):
        link.push(_output("発表会を開くかを決めます。"))
        await wait_until(lambda: h.session.stats.mid_sentence_pauses == 1)
    assert h.session.stats.held_back_endings == 1
    assert "no new speech had been sent" in caplog.text
    await h.session.aclose()


async def test_a_forced_stop_while_gemini_is_still_translating_is_held_back(
    harness, monkeypatch, caplog
):
    """GATE_MAX_TAIL_SEC after the speech the input stops even if Gemini is still
    speaking. What it had not said yet comes with the next audio: held back."""
    monkeypatch.setattr(session_module, "MID_SENTENCE_PAUSE_SEC", 0.2)
    monkeypatch.setattr(session_module, "GATE_REPLY_IDLE_SEC", 5.0)
    monkeypatch.setattr(session_module, "GATE_REPLY_OPEN_IDLE_SEC", 5.0)
    monkeypatch.setattr(session_module, "GATE_REPLY_WAIT_SEC", 5.0)
    monkeypatch.setattr(session_module, "GATE_MAX_TAIL_SEC", 0.4)
    h = harness
    link = await _started(h)
    with caplog.at_level("WARNING", logger="translator.session"):
        h.mic.feed(LOUD, *[QUIET] * 20)
        await wait_until(lambda: len(link.sent) == 21)
        unfinished = _output("来月どの都市で")
        unfinished["serverContent"].update(_audio(VOICE_1)["serverContent"])
        link.push(unfinished)
        await wait_until(lambda: h.session.stats.captions_sent == 1)
        await _feed_quiet_for(h, 0.6)
        await wait_until(lambda: link.ended_stream)
        assert "Gemini was still translating" in caplog.text
        sent = len(link.sent)
        h.mic.feed(LOUD)  # the next audio
        await wait_until(lambda: len(link.sent) > sent)
        link.push(_output("発表会を開くかを決めます。"))
        await wait_until(lambda: h.session.stats.mid_sentence_pauses == 1)
    assert h.session.stats.held_back_endings == 1
    assert h.session.stats.open_endings == 0  # a forced stop is not an open ending
    await h.session.aclose()
