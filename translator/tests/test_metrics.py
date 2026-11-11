"""Latency and statistics helpers."""

from __future__ import annotations

import array
import json

from config import GEMINI_CHUNK_MS, SPEECH_ONSET_QUIET_SEC
from metrics import (
    LatencyTracker,
    MetricsSink,
    SessionStats,
    SpeechDetector,
    chunk_rms,
    is_silent,
    percentile,
    process_status,
)


def _chunk(amplitude: int) -> bytes:
    return array.array("h", [amplitude] * 1600).tobytes()


def test_chunk_rms():
    assert chunk_rms(_chunk(0)) == 0
    assert round(chunk_rms(_chunk(1000))) == 1000
    assert chunk_rms(b"") == 0


def test_is_silent_accepts_digital_silence_and_tiny_noise_only():
    assert is_silent(bytes(12000))  # Gemini's output while nobody speaks
    assert is_silent(array.array("h", [40, -40, 0] * 100).tobytes())
    assert not is_silent(array.array("h", [0] * 299 + [65]).tobytes())
    assert not is_silent(array.array("h", [0] * 299 + [-2000]).tobytes())
    assert is_silent(b"")


def test_speech_onset_needs_enough_quiet_first():
    """An onset is the start of a turn (SPEECH_ONSET_QUIET_SEC of quiet before it),
    not a pause between sentences."""
    detector = SpeechDetector()
    loud, quiet = _chunk(3000), _chunk(0)
    needed = round(SPEECH_ONSET_QUIET_SEC * 1000 / GEMINI_CHUNK_MS)
    assert needed == 25
    assert detector.feed(loud) == (True, True)  # starts "quiet for long"
    assert detector.feed(loud) == (True, False)
    for _ in range(10):
        detector.feed(quiet)
    assert detector.feed(loud) == (True, False)  # a 1 s pause between sentences
    for _ in range(needed):
        detector.feed(quiet)
    assert detector.quiet_chunks == needed
    assert detector.feed(loud) == (True, True)


def test_latency_tracker():
    tracker = LatencyTracker()
    assert tracker.output_audio(5.0) is None  # no onset yet
    tracker.onset(10.0)
    tracker.onset(10.5)  # the first onset of the utterance counts
    assert tracker.output_audio(13.0) == 3.0
    assert tracker.output_audio(13.5) is None
    assert list(tracker.samples) == [3.0]


def test_percentile():
    assert percentile([], 50) is None
    assert percentile([3.0, 1.0, 2.0], 50) == 2.0
    assert percentile([1.0, 2.0, 3.0, 4.0], 95) == 4.0


def test_session_stats_summary():
    stats = SessionStats()
    stats.latency.onset(0.0)
    stats.latency.output_audio(2.5)
    summary = stats.summary()
    assert summary["latency_n"] == 1
    assert summary["latency_p50"] == 2.5
    assert summary["fatal"] == 0


def test_metrics_sink(tmp_path):
    path = tmp_path / "metrics.jsonl"
    sink = MetricsSink(str(path))
    sink.write("status", room="abc-defg-hij", rss_mb=50.0)
    sink.write("latency", sec=2.1)
    lines = [json.loads(line) for line in path.read_text().splitlines()]
    assert [line["event"] for line in lines] == ["status", "latency"]
    assert lines[0]["rss_mb"] == 50.0
    disabled = MetricsSink(None)
    assert not disabled.enabled
    disabled.write("status")  # no-op


def test_metrics_sink_from_env(monkeypatch, tmp_path):
    assert not MetricsSink.from_env().enabled
    monkeypatch.setenv("TRANSLATOR_METRICS_FILE", str(tmp_path / "m.jsonl"))
    assert MetricsSink.from_env().enabled


def test_process_status_reports_memory():
    status = process_status()
    assert status["rss_mb"] > 0
