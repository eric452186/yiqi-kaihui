"""Unit tests for the Gemini session setup (model code and translation config)."""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

# Make `src/` importable
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from config import NATIVE_LANG, SUPPORTED_LANGS, gemini_model
from session import build_setup_payload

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
