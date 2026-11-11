"""Constants for the translation agent."""

from __future__ import annotations

import hashlib
import os
from pathlib import Path

from dotenv import dotenv_values

# --- Gemini settings (key and model) ---

# Live Translate is still a preview model; Google may rename it. The model code
# comes from GEMINI_MODEL (CLAUDE.md), falling back to this default when it is
# unset or blank.
DEFAULT_GEMINI_MODEL = "gemini-3.5-live-translate-preview"

# Local development keeps the key in translator/.env.local (the agent runs with
# translator/ as its working directory). The file is re-read on every new Gemini
# connection and polled by the router (CONFIG_POLL_SEC), so editing the key or the
# model takes effect without restarting the agent (stage 5). On LiveKit Cloud the
# file does not exist (.dockerignore) and the secrets arrive as environment
# variables, so the environment is used instead. Tests point this elsewhere.
ENV_FILE = Path(".env.local")


def _setting(name: str) -> str:
    """A Gemini setting: from ENV_FILE when that file exists (it is the source of
    truth during development, even when the line is missing), else from the
    environment."""
    if ENV_FILE.is_file():
        try:
            return (dotenv_values(ENV_FILE).get(name) or "").strip()
        except OSError:
            pass
    return os.environ.get(name, "").strip()


def gemini_api_key() -> str:
    """The Gemini API key for new connections ("" when missing). Never log it."""
    return _setting("GEMINI_API_KEY")


def gemini_model() -> str:
    """Model code for new Gemini connections.

    Read at call time, not import time: the key and model can change while the
    agent runs (see ENV_FILE), and LiveKit Cloud injects secrets as environment
    variables.
    """
    return _setting("GEMINI_MODEL") or DEFAULT_GEMINI_MODEL


def gemini_settings_fingerprint() -> str:
    """Changes whenever the key or the model changes (a hash: the key itself is
    never kept in logs or compared in plain text outside this process)."""
    raw = f"{gemini_api_key()}\0{gemini_model()}".encode()
    return hashlib.sha256(raw).hexdigest()[:16]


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

# Marker attribute on the translator agent participant, so two translators that
# end up in the same room (a re-dispatch race) can find each other: the one with
# the larger identity leaves (the frontend listens to the smaller one).
TRANSLATOR_MARKER_ATTR = "yiqi.translator"

# --- Gemini connection (stage 5; values measured 2026-11-11, see CLAUDE.md) ---

# Audio goes to Gemini in 100 ms chunks (Live Translate guide); the example sent a
# message every 10 ms.
GEMINI_CHUNK_MS = 100

# Only speech goes to Gemini (2026-11-11, agreed with the user; CLAUDE.md 技術架構):
# a chunk at least GATE_RMS_THRESHOLD loud (RMS of int16 samples; speech from a
# browser mic is usually 1000-5000, noise-suppressed silence well under 100) opens
# the gate, the GATE_PREROLL_MS before it is sent too (so the first syllable is not
# cut), and GATE_TAIL_MS after the last loud chunk the gate closes with
# audioStreamEnd. Silence costs no tokens: every translation used to stream ~25
# input tokens/s even when nobody spoke, and six of them hit the free-tier
# per-minute quota in the 30-minute test.
GATE_RMS_THRESHOLD = 250.0
GATE_PREROLL_MS = 500
GATE_TAIL_MS = 2000

# The gate must not close while Gemini is still speaking the translation (measured
# 2026-11-11 after the user's hands-on test heard translations stop halfway and
# continue seconds later). Gemini's output follows its input: when the input stops
# before the translation is finished (with or without audioStreamEnd), the end of
# the translation is held back until audio arrives again, i.e. until the speaker
# makes a sound; and the next phrase then often starts with an early fragment and a
# pause. With input that kept flowing until the translation was done, 8 of 8 runs
# were as smooth as with input that never stops. So after the speaker went quiet the
# (quiet) mic audio keeps going until
# - Gemini's audible translation has been quiet for GATE_REPLY_IDLE_SEC, or
# - no audible translation came at all for GATE_REPLY_WAIT_SEC after the last speech
#   (a noise, or a very short utterance whose translation starts ~2 s after it), or
# - GATE_MAX_TAIL_SEC passed since the last speech (never keep streaming for good),
# and only then audioStreamEnd is sent. Costs about 2 more seconds of audio per
# utterance (GATE_TAIL_MS alone closed the gate 2 s after the speech).
GATE_REPLY_IDLE_SEC = 1.5
GATE_REPLY_WAIT_SEC = 4.0
GATE_MAX_TAIL_SEC = 20.0
# While the last translated text left its sentence unfinished, "quiet" has to last
# longer: Gemini also pauses in the middle of a sentence while the speaker keeps
# talking (the 12-minute test of 2026-11-11 with six translations: 4 times, each
# 1.75-2.0 s), and such a pause right after the speech must not be taken for the
# end of the translation - the input would stop and the rest would be held back.
GATE_REPLY_OPEN_IDLE_SEC = 4.0

# Live Translate streams its output in real time and never stops: while nobody
# speaks (also after audioStreamEnd) it keeps sending 250 ms chunks of digital
# silence, four a second (measured 2026-11-11). A chunk whose samples all stay
# within +-OUTPUT_SILENCE_PEAK counts as silent. At most OUTPUT_SILENCE_KEEP_MS of
# silence in a row is played and the rest is skipped, so translated speech never
# waits behind silence (after a goAway switch the old connection's silent tail used
# to delay the new one for good) and any delay that built up is gone at the next
# pause. Pauses inside the translated speech (shorter than that) stay as they are.
OUTPUT_SILENCE_PEAK = 64
OUTPUT_SILENCE_KEEP_MS = 1000

# Gemini closes a connection that received no audio for 120 s (1008 "Session closed
# due to client inactivity", measured 2026-11-11); with the gate a quiet speaker
# sends nothing. 100 ms of silence resets that timer (measured: a connection that
# got one every 45 s stayed open), so a connection that got no audio for this long
# gets one.
GEMINI_KEEPALIVE_SEC = 60.0

# Long sessions: without context window compression an audio-only session ends
# after 15 minutes; with the sliding window it can run indefinitely.
GEMINI_CONTEXT_COMPRESSION: dict = {"slidingWindow": {}}

# Waiting for setupComplete after the WebSocket opens (measured 0.3-0.7 s).
GEMINI_SETUP_TIMEOUT_SEC = 10.0

# Gemini sends something about every 0.2 s even during silence (transcription
# markers, usage, resumption updates). Nothing for this long = a dead connection.
GEMINI_IDLE_TIMEOUT_SEC = 8.0

# WebSocket keepalive pings (the example used 20/20, i.e. up to 40 s to notice).
GEMINI_PING_INTERVAL_SEC = 10.0
GEMINI_PING_TIMEOUT_SEC = 10.0

# goAway (the server will reset the connection, about every 10 minutes): the next
# connection resumes the session and takes over at a pause in the speech (this
# much quiet), or at the latest GOAWAY_SAFETY_SEC before the old one is cut.
SWITCH_QUIET_MS = 600
GOAWAY_SAFETY_SEC = 2.0

# After a switch the old connection finishes translating what it already heard:
# it is closed once no audible translated audio arrived for DRAIN_IDLE_SEC and at
# least DRAIN_AFTER_SPEECH_SEC passed since the last speech it was sent (at most
# DRAIN_MAX_SEC). Measured 2026-11-11: the last audible translation came up to 2.9 s
# after the last loud input, after a 1.5 s silent gap when a short phrase followed a
# pause, so "1.5 s without audio" alone could cut off the last words. Its audio and
# captions play before the new connection's. While it drains it is sent silence
# (not audioStreamEnd): a connection whose input stops holds back the end of the
# translation (see GATE_REPLY_IDLE_SEC), and for a connection about to be closed
# that end would be lost.
DRAIN_IDLE_SEC = 1.5
DRAIN_AFTER_SPEECH_SEC = 4.5
DRAIN_MAX_SEC = 8.0
# The same for a connection that is being replaced: while its last text left the
# sentence unfinished it is only "done" after this much quiet (see
# GATE_REPLY_OPEN_IDLE_SEC), within DRAIN_MAX_SEC.
DRAIN_OPEN_IDLE_SEC = 4.0

# Gemini can refuse the extra connection a goAway switch needs (the 2026-11-11 long
# test: 4 of 14 switches, when several translations got goAway together and the
# free-tier quota was close). Try again every SWITCH_RETRY_SEC; once fewer than
# SWITCH_RECONNECT_LEAD_SEC are left, close the old connection at a pause instead
# (it gets RECONNECT_DRAIN_SEC to finish) and reconnect right after, rather than
# letting the server abort it (1008) and lose what it was still translating.
SWITCH_RETRY_SEC = 5.0
SWITCH_RECONNECT_LEAD_SEC = 12.0
RECONNECT_DRAIN_SEC = 3.0

# While reconnecting after an unexpected drop, keep the most recent audio and send
# it to the new connection, so a short drop does not lose words.
RECONNECT_BUFFER_SEC = 5.0

# Backoff between reconnect attempts after unexpected drops (then the last value
# repeats), so translation is back within ~5 s once the network returns.
GEMINI_RECONNECT_BACKOFF_SEC = [0.5, 1.0, 2.0, 3.0, 5.0]

# If the connection is not back after this long, the translated track is
# unpublished so listeners fall back to the original voice (CLAUDE.md 備援); it
# is published again when the connection is back.
OUTAGE_UNPUBLISH_SEC = 5.0

# Errors that retrying soon cannot fix (bad or missing key, no permission, unknown
# model): stop that translation, retry this often or as soon as the key or model
# changes.
FATAL_RETRY_SEC = 60.0

# Quota errors ("You exceeded your current quota", 1011) are usually per-minute
# limits: retry sooner, then less often while they keep failing (the long test saw
# each one recover at the first retry after 60 s, i.e. listeners heard the original
# voice for a whole minute).
QUOTA_RETRY_SEC = [15.0, 30.0, 60.0]

# How often the router re-reads the Gemini key/model (ENV_FILE).
CONFIG_POLL_SEC = 2.0

# For a speaker who chose no language (原文), the source language shown to listeners
# is the one detected most often across all of the speaker's sessions in this window
# (source_language.py). A speaker who chose a language is shown with that language.
SOURCE_LANG_WINDOW_SEC = 8.0

# --- Diagnostics (2026-11-11: "the translation stops halfway") ---

# A translated text piece that comes this long after the previous one, which left
# its sentence unfinished, is logged as a pause in the middle of a sentence.
MID_SENTENCE_PAUSE_SEC = 1.5
# Translated audio/captions handed to LiveKit this long after they arrived from
# Gemini (the output pump is behind: slow sending, or a burst from Gemini).
OUTPUT_LAG_WARN_SEC = 1.5
# One send (audio to Gemini, or one caption to LiveKit) that takes this long.
SLOW_SEND_SEC = 0.5
# At most one warning of each kind per translation in this many seconds.
DIAGNOSTIC_LOG_INTERVAL_SEC = 10.0
# The agent itself standing still (no CPU time, or something blocking its event
# loop) pauses every translation in the room: a timer that should fire every
# LOOP_STALL_CHECK_SEC and is this late is logged, so a pause that listeners heard
# can be told apart from Gemini pausing.
LOOP_STALL_CHECK_SEC = 0.5
LOOP_STALL_WARN_SEC = 1.0

# --- Statistics ---

# One "agent status" log line per room this often (sessions, memory, tasks).
STATS_LOG_INTERVAL_SEC = 60.0

# Speech onset for latency measurement: a 100 ms chunk louder than this RMS
# (int16) after at least SPEECH_ONSET_QUIET_SEC of quieter chunks. 2.5 s counts the
# start of a turn, not every sentence in it: between sentences the translation of
# the previous one is still playing (it lags about 3 s), so "first translated audio
# after the onset" would not belong to that onset (the 2026-11-11 dry run showed
# p95 of 15 s with 1 s).
SPEECH_RMS_THRESHOLD = 500.0
SPEECH_ONSET_QUIET_SEC = 2.5

# Set to a file path to also write metrics as JSON lines (the long test uses it).
METRICS_FILE_ENV = "TRANSLATOR_METRICS_FILE"
