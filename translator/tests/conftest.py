"""Shared test setup: never read the real translator/.env.local (it holds the user's
keys) and never inherit a Gemini key or model from the shell."""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

# Make `src/` importable
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

import config


@pytest.fixture(autouse=True)
def _isolated_gemini_settings(monkeypatch, tmp_path):
    monkeypatch.setattr(config, "ENV_FILE", tmp_path / "missing.env.local")
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("GEMINI_MODEL", raising=False)
    monkeypatch.delenv("TRANSLATOR_METRICS_FILE", raising=False)
