"""Constants for the translation agent."""

from __future__ import annotations

import os

# --- Gemini Live ---

# Live Translate is still a preview model; Google may rename it. The model code
# comes from the GEMINI_MODEL environment variable (CLAUDE.md), falling back to
# this default when it is unset or blank.
DEFAULT_GEMINI_MODEL = "gemini-3.5-live-translate-preview"


def gemini_model() -> str:
    """Model code for new Gemini sessions.

    Read at call time, not import time: agent.py loads `.env.local` only after
    importing the router/session modules, and LiveKit Cloud injects secrets as
    environment variables.
    """
    return os.environ.get("GEMINI_MODEL", "").strip() or DEFAULT_GEMINI_MODEL


# translationConfig.echoTargetLanguage (Live Translate docs): when the input
# speech is already in the target language, True makes the model repeat it
# ("parrot") instead of staying silent. A speaker who switches to the listener's
# language mid-meeting therefore stays audible (CLAUDE.md 語言規則).
ECHO_TARGET_LANGUAGE = True

# Gemini Live API audio formats.
GEMINI_INPUT_SAMPLE_RATE = 16000  # Gemini expects 16kHz mono PCM in
GEMINI_OUTPUT_SAMPLE_RATE = 24000  # Gemini emits 24kHz mono PCM out
AUDIO_CHANNELS = 1

# --- LiveKit ---

# Track attribute keys for translator-published tracks.
TRACK_ATTR_KIND = "kind"
TRACK_ATTR_SOURCE_IDENTITY = "source_identity"
TRACK_ATTR_TARGET_LANG = "target_lang"

# Marker value for the `kind` attribute on translator tracks.
TRANSLATION_TRACK_KIND = "translation"

# Participant attribute carrying each participant's chosen language.
PARTICIPANT_LANG_ATTR = "lang"

# Sentinel meaning "no translation, native passthrough."
NATIVE_LANG = "none"

# Languages participants can pick (CLAUDE.md 支援語言), as Live Translate BCP-47
# codes. Must match SUPPORTED_LANG_CODES in src/lib/translationLanguages.ts —
# a frontend unit test compares the two lists.
SUPPORTED_LANGS: tuple[str, ...] = (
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

# --- Router behavior ---

# Debounce window for room state changes before reconciling sessions.
RECONCILE_DEBOUNCE_SEC = 0.25

# How long to keep a session warm after its last demand disappears
# (speaker mutes, or the last listener for a target language leaves).
SESSION_GRACE_SEC = 10.0

# --- Gemini connection ---

# Exponential backoff schedule for reconnecting a failed Gemini session.
GEMINI_RECONNECT_BACKOFF_SEC = [0.5, 1.0, 2.0, 4.0, 8.0, 16.0, 30.0]
GEMINI_MAX_FAILURES_BEFORE_LONG_BACKOFF = 5
