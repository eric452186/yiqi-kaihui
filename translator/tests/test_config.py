"""Gemini key/model settings: re-read from translator/.env.local (stage 5)."""

from __future__ import annotations

import config


def _env_file(tmp_path, monkeypatch, text: str):
    path = tmp_path / ".env.local"
    path.write_text(text)
    monkeypatch.setattr(config, "ENV_FILE", path)
    return path


def test_key_comes_from_the_environment_without_an_env_file(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", " env-key ")
    assert config.gemini_api_key() == "env-key"


def test_missing_key_is_empty():
    assert config.gemini_api_key() == ""


def test_env_file_is_reread_on_every_call(tmp_path, monkeypatch):
    path = _env_file(tmp_path, monkeypatch, "GEMINI_API_KEY=first\n")
    assert config.gemini_api_key() == "first"
    path.write_text("GEMINI_API_KEY=second\n")
    assert config.gemini_api_key() == "second"


def test_env_file_wins_over_the_environment(tmp_path, monkeypatch):
    """load_dotenv() copied the file into the environment at startup; after an edit
    the file is the truth, even when the line was removed."""
    monkeypatch.setenv("GEMINI_API_KEY", "stale-from-startup")
    path = _env_file(tmp_path, monkeypatch, "GEMINI_API_KEY=edited\n")
    assert config.gemini_api_key() == "edited"
    path.write_text("LIVEKIT_URL=wss://example\n")
    assert config.gemini_api_key() == ""


def test_model_from_env_file_or_default(tmp_path, monkeypatch):
    path = _env_file(tmp_path, monkeypatch, "# GEMINI_MODEL=commented\n")
    assert config.gemini_model() == config.DEFAULT_GEMINI_MODEL
    path.write_text("GEMINI_MODEL=gemini-4-live-translate\n")
    assert config.gemini_model() == "gemini-4-live-translate"
    path.write_text("GEMINI_MODEL=   \n")
    assert config.gemini_model() == config.DEFAULT_GEMINI_MODEL


def test_fingerprint_changes_with_key_or_model_and_hides_the_key(tmp_path, monkeypatch):
    path = _env_file(tmp_path, monkeypatch, "GEMINI_API_KEY=secret-one\n")
    first = config.gemini_settings_fingerprint()
    assert "secret-one" not in first
    assert config.gemini_settings_fingerprint() == first
    path.write_text("GEMINI_API_KEY=secret-two\n")
    second = config.gemini_settings_fingerprint()
    assert second != first
    path.write_text("GEMINI_API_KEY=secret-two\nGEMINI_MODEL=other-model\n")
    assert config.gemini_settings_fingerprint() != second
