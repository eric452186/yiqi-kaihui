"""Translation statistics: latency per utterance, connection counters, process status.

Logged as one "agent status" line per room every STATS_LOG_INTERVAL_SEC (router.py)
and, when TRANSLATOR_METRICS_FILE is set, also written as JSON lines for the long
test (CLAUDE.md 階段 5). Nothing here contains audio, transcripts or keys.
"""

from __future__ import annotations

import array
import asyncio
import contextlib
import json
import logging
import math
import os
import time
from collections import deque
from dataclasses import dataclass, field
from typing import Any

from config import (
    GEMINI_CHUNK_MS,
    METRICS_FILE_ENV,
    OUTPUT_SILENCE_PEAK,
    SPEECH_ONSET_QUIET_SEC,
    SPEECH_RMS_THRESHOLD,
)

logger = logging.getLogger("translator.metrics")


def chunk_rms(pcm: bytes) -> float:
    """RMS of little-endian int16 PCM."""
    samples = array.array("h")
    samples.frombytes(pcm[: len(pcm) - (len(pcm) % 2)])
    if not samples:
        return 0.0
    return math.sqrt(sum(s * s for s in samples) / len(samples))


def is_silent(pcm: bytes, peak: int = OUTPUT_SILENCE_PEAK) -> bool:
    """True when every int16 sample stays within +-peak (Gemini's output during
    silence is exactly zero). Cheap enough for every 250 ms output chunk."""
    samples = array.array("h")
    samples.frombytes(pcm[: len(pcm) - (len(pcm) % 2)])
    if not samples:
        return True
    return max(samples) <= peak and min(samples) >= -peak


class SpeechDetector:
    """Loud/quiet per 100 ms input chunk, quiet streaks and speech onsets."""

    def __init__(self, threshold: float = SPEECH_RMS_THRESHOLD) -> None:
        self._threshold = threshold
        self._onset_quiet_chunks = max(
            1, round(SPEECH_ONSET_QUIET_SEC * 1000 / GEMINI_CHUNK_MS)
        )
        self.quiet_chunks = self._onset_quiet_chunks  # start as "quiet for long"
        self.last_rms = 0.0

    def feed(self, pcm: bytes) -> tuple[bool, bool]:
        """Returns (loud, onset): onset = first loud chunk after enough quiet.
        The chunk's RMS stays in `last_rms` (the speech gate uses it too)."""
        self.last_rms = chunk_rms(pcm)
        loud = self.last_rms >= self._threshold
        onset = loud and self.quiet_chunks >= self._onset_quiet_chunks
        self.quiet_chunks = 0 if loud else self.quiet_chunks + 1
        return loud, onset


class LatencyTracker:
    """Speech onset (input) -> first translated audio (output) for each utterance."""

    def __init__(self, keep: int = 500) -> None:
        self._pending_onset: float | None = None
        self.samples: deque[float] = deque(maxlen=keep)

    def onset(self, now: float) -> None:
        if self._pending_onset is None:
            self._pending_onset = now

    def output_audio(self, now: float) -> float | None:
        if self._pending_onset is None:
            return None
        latency = now - self._pending_onset
        self._pending_onset = None
        self.samples.append(latency)
        return latency

    def reset(self) -> None:
        """Forget a pending onset (e.g. the connection changed before any output)."""
        self._pending_onset = None


def percentile(values: list[float], pct: float) -> float | None:
    if not values:
        return None
    ordered = sorted(values)
    index = min(len(ordered) - 1, max(0, math.ceil(pct / 100 * len(ordered)) - 1))
    return round(ordered[index], 2)


@dataclass
class SessionStats:
    """Counters for one (speaker, target language) translation."""

    links_opened: int = 0
    go_aways: int = 0
    planned_switches: int = 0
    reconnect_switches: int = 0
    # goAway switches where the old connection stopped in the middle of a sentence.
    switches_mid_sentence: int = 0
    gate_opens: int = 0
    keepalives: int = 0
    audio_chunks_in: int = 0
    audio_chunks_sent: int = 0
    resumed: int = 0
    resume_failed: int = 0
    unexpected_drops: int = 0
    fatal_errors: int = 0
    outage_unpublishes: int = 0
    audio_chunks_out: int = 0
    silent_chunks_skipped: int = 0
    # audioStreamEnd messages sent (the gate closing after Gemini finished speaking).
    stream_ends: int = 0
    # Diagnostics for "the translation stops halfway" (session.py):
    # translated text that stopped for a while in the middle of a sentence,
    mid_sentence_pauses: int = 0
    # of those: the input to Gemini had stopped before Gemini finished the
    # sentence, and its end came later (what the gate is built to prevent),
    held_back_endings: int = 0
    # Not pauses: the translation went quiet with its last sentence unfinished
    # (mostly just no full stop at the end), so the input stopped there,
    open_endings: int = 0
    # the most the output pump was behind Gemini (seconds),
    max_output_lag: float = 0.0
    # and single sends that took long (audio to Gemini, captions to LiveKit).
    slow_audio_sends: int = 0
    slow_caption_sends: int = 0
    captions_sent: int = 0
    # Tokens Gemini reported (usageMetadata): what the paid tier bills.
    tokens_in: int = 0
    tokens_out: int = 0
    last_error: str | None = None
    latency: LatencyTracker = field(default_factory=LatencyTracker)

    def summary(self) -> dict[str, Any]:
        lat = list(self.latency.samples)
        return {
            "links": self.links_opened,
            "go_aways": self.go_aways,
            "switches": self.planned_switches,
            "reconnect_switches": self.reconnect_switches,
            "switches_mid_sentence": self.switches_mid_sentence,
            "gate_opens": self.gate_opens,
            "keepalives": self.keepalives,
            "sent_ratio": round(self.audio_chunks_sent / self.audio_chunks_in, 3)
            if self.audio_chunks_in
            else None,
            "resumed": self.resumed,
            "resume_failed": self.resume_failed,
            "drops": self.unexpected_drops,
            "fatal": self.fatal_errors,
            "outage_unpublish": self.outage_unpublishes,
            "audio_out": self.audio_chunks_out,
            "silence_skipped": self.silent_chunks_skipped,
            "stream_ends": self.stream_ends,
            "mid_sentence_pauses": self.mid_sentence_pauses,
            "held_back_endings": self.held_back_endings,
            "open_endings": self.open_endings,
            "max_output_lag": round(self.max_output_lag, 2),
            "slow_audio_sends": self.slow_audio_sends,
            "slow_caption_sends": self.slow_caption_sends,
            "captions": self.captions_sent,
            "tokens_in": self.tokens_in,
            "tokens_out": self.tokens_out,
            "latency_n": len(lat),
            "latency_p50": percentile(lat, 50),
            "latency_p95": percentile(lat, 95),
            "latency_max": round(max(lat), 2) if lat else None,
            "last_error": self.last_error,
        }


def process_status() -> dict[str, Any]:
    """Memory of this job process and of its parent (the agent worker), and the
    number of asyncio tasks."""
    status: dict[str, Any] = {}
    try:
        import psutil

        proc = psutil.Process()
        status["rss_mb"] = round(proc.memory_info().rss / 2**20, 1)
        parent = proc.parent()
        if parent is not None:
            status["parent_rss_mb"] = round(parent.memory_info().rss / 2**20, 1)
    except Exception:  # psutil missing or no permission: memory is optional
        pass
    with contextlib.suppress(RuntimeError):
        status["tasks"] = len(asyncio.all_tasks())
    return status


class MetricsSink:
    """Appends JSON lines to TRANSLATOR_METRICS_FILE when it is set (else no-op)."""

    def __init__(self, path: str | None) -> None:
        self._path = path or None

    @classmethod
    def from_env(cls) -> MetricsSink:
        return cls(os.environ.get(METRICS_FILE_ENV, "").strip() or None)

    @property
    def enabled(self) -> bool:
        return self._path is not None

    def write(self, event: str, **fields: Any) -> None:
        if not self._path:
            return
        record = {"ts": round(time.time(), 3), "event": event, **fields}
        try:
            with open(self._path, "a", encoding="utf-8") as f:
                f.write(json.dumps(record, ensure_ascii=False) + "\n")
        except OSError as exc:
            logger.debug("metrics write failed: %s", exc)
