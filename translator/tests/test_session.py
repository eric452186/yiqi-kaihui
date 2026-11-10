"""Unit tests for the Gemini session: setup (model code, translation config,
transcriptions) and the lk.translation captions it publishes."""

from __future__ import annotations

import asyncio
import json
import sys
from pathlib import Path
from unittest.mock import MagicMock

import pytest

# Make `src/` importable
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

import session as session_module
from config import NATIVE_LANG, SUPPORTED_LANGS, gemini_model
from session import GeminiSession, build_setup_payload

DEFAULT_MODEL = "gemini-3.5-live-translate-preview"


def test_gemini_model_defaults_to_live_translate_preview(monkeypatch):
    monkeypatch.delenv("GEMINI_MODEL", raising=False)
    assert gemini_model() == DEFAULT_MODEL


@pytest.mark.parametrize("value", ["", "   "])
def test_blank_gemini_model_uses_default(monkeypatch, value):
    monkeypatch.setenv("GEMINI_MODEL", value)
    assert gemini_model() == DEFAULT_MODEL


def test_gemini_model_comes_from_env(monkeypatch):
    monkeypatch.setenv("GEMINI_MODEL", " gemini-4-live-translate ")
    assert gemini_model() == "gemini-4-live-translate"


def test_setup_payload_turns_on_echo_target_language(monkeypatch):
    monkeypatch.delenv("GEMINI_MODEL", raising=False)
    setup = build_setup_payload("ja")["setup"]
    assert setup["model"] == f"models/{DEFAULT_MODEL}"
    assert setup["generationConfig"]["translationConfig"] == {
        "targetLanguageCode": "ja",
        "echoTargetLanguage": True,
    }
    # The rest is unchanged from the upstream example.
    assert setup["generationConfig"]["responseModalities"] == ["AUDIO"]
    assert setup["outputAudioTranscription"] == {}
    assert setup["realtimeInputConfig"] == {
        "automaticActivityDetection": {"disabled": False}
    }


def test_setup_payload_turns_on_input_transcription_at_setup_level():
    """Stage 4: the detected source language comes from inputTranscription. It must
    be a setup field: inside generationConfig Gemini closes the socket (1007)."""
    setup = build_setup_payload("ja")["setup"]
    assert setup["inputAudioTranscription"] == {}
    assert "inputAudioTranscription" not in setup["generationConfig"]
    assert "outputAudioTranscription" not in setup["generationConfig"]


def test_setup_payload_uses_model_from_env(monkeypatch):
    monkeypatch.setenv("GEMINI_MODEL", "gemini-4-live-translate")
    setup = build_setup_payload("zh-Hant")["setup"]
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


# --- Captions published to lk.translation (stage 4) -------------------------------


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
    """Records every text stream the session sends."""

    def __init__(self) -> None:
        self.sent: list[dict] = []

    async def stream_text(self, *, topic: str, sender_identity: str, attributes: dict):
        header = {"topic": topic, "sender": sender_identity, **attributes}
        return _FakeWriter(self.sent, header)


def _make_session(monkeypatch) -> tuple[GeminiSession, _FakeLocalParticipant]:
    monkeypatch.setattr(session_module, "make_audio_source", MagicMock)
    room = MagicMock()
    room.local_participant = _FakeLocalParticipant()
    gemini = GeminiSession(
        room=room,
        speaker_identity="speaker-a",
        speaker_track=MagicMock(),
        target_lang="ja",
        gemini_api_key="test-key",
    )
    return gemini, room.local_participant


async def _pump(gemini: GeminiSession, messages: list[dict]) -> asyncio.Event:
    async def ws():
        for message in messages:
            yield json.dumps(message, ensure_ascii=False)

    setup_complete = asyncio.Event()
    await gemini._pump_output(ws(), setup_complete)
    return setup_complete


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


async def test_captions_follow_sentences_pauses_and_the_detected_language(monkeypatch):
    """Message order recorded from Gemini Live Translate (zh speech -> ja, then the
    speaker switches to English); no turnComplete ever arrives."""
    gemini, participant = _make_session(monkeypatch)
    setup_complete = await _pump(
        gemini,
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
            _output("おはようございます。"),
        ],
    )
    assert setup_complete.is_set()
    assert _captions(participant.sent) == [
        ("皆さん、こんにちは。", "true", "zh"),
        ("今日は新製品", "false", "zh"),
        ("の発売計画について話し", "false", "zh"),
        ("合います。", "true", "zh"),
        ("まず", "false", "zh"),
        ("", "true", "zh"),
        ("おはようございます。", "true", "en"),
    ]
    for caption in participant.sent:
        assert caption["topic"] == "lk.translation"
        assert caption["sender"] == "speaker-a"
        assert caption["source_identity"] == "speaker-a"
        assert caption["target_lang"] == "ja"


async def test_caption_without_detected_language_has_no_source_lang(monkeypatch):
    gemini, participant = _make_session(monkeypatch)
    await _pump(gemini, [_output("こんにちは。")])
    assert participant.sent == [
        {
            "topic": "lk.translation",
            "sender": "speaker-a",
            "target_lang": "ja",
            "source_identity": "speaker-a",
            "final": "true",
            "text": "こんにちは。",
        }
    ]


async def test_turn_complete_finishes_an_open_caption(monkeypatch):
    gemini, participant = _make_session(monkeypatch)
    await _pump(
        gemini,
        [
            _output("今日は"),
            {"serverContent": {"turnComplete": True}},
            {"serverContent": {"turnComplete": True}},
        ],
    )
    assert _captions(participant.sent) == [
        ("今日は", "false", None),
        ("", "true", None),
    ]


async def test_closing_the_session_finishes_an_open_caption(monkeypatch):
    gemini, participant = _make_session(monkeypatch)
    await _pump(gemini, [_input("今天", "zh"), _output("今日は")])
    await gemini.aclose()
    assert _captions(participant.sent) == [
        ("今日は", "false", "zh"),
        ("", "true", "zh"),
    ]


async def test_closing_after_a_finished_sentence_sends_nothing_more(monkeypatch):
    gemini, participant = _make_session(monkeypatch)
    await _pump(gemini, [_output("今日は。")])
    await gemini.aclose()
    assert _captions(participant.sent) == [("今日は。", "true", None)]
