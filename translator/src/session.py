"""One translation (speaker -> target language) over Gemini Live Translate.

The upstream example kept one WebSocket per translation and reconnected with backoff
from scratch. Stage 5 (CLAUDE.md) keeps a translation going for a whole meeting:

- Session resumption: every connection asks for resumption handles; a new connection
  resumes the session with the latest one (context and voice continue). An unknown
  handle (1008 "session not found") starts a fresh session.
- goAway (the server resets a connection about every 10 minutes): the next connection
  is opened while the old one still works ("make before break", measured to be
  allowed), input moves over at a pause in the speech (or just before the deadline),
  the old connection gets silence until it finished translating what it heard, and
  its audio/captions play before the new connection's. Nothing is dropped and
  nothing overlaps.
- Unexpected drops (network, server errors, no message for GEMINI_IDLE_TIMEOUT_SEC):
  reconnect at once with the handle, keep the last RECONNECT_BUFFER_SEC of audio and
  send it to the new connection. If the connection is not back after
  OUTAGE_UNPUBLISH_SEC the translated track is unpublished, so listeners fall back to
  the original voice (CLAUDE.md 備援); it is published again when the connection is
  back.
- Errors that retrying soon cannot fix (bad/missing key, no permission, quota
  exhausted, unknown model): unpublish, log the reason, retry later (quota: 15 s,
  30 s, then 60 s; others: FATAL_RETRY_SEC) or as soon as the key/model changes
  (config_changed(), polled by the router).
- If the next connection for a goAway switch cannot be opened (e.g. the quota
  refuses the extra connection), keep retrying; when time runs out, close the old
  connection at a pause before the server's cut-off and reconnect right away.
- The translated track is published only after Gemini's setup completed, so a
  listener never subscribes to a track that stays silent because Gemini failed.
- Audio goes to Gemini in 100 ms chunks, and only while the speaker makes a sound
  or Gemini is still speaking the translation (the gate in _pump_input; agreed with
  the user to save quota). Gemini's output follows its input: when the input stops
  before the translation is finished, the end of the translation is held back until
  audio arrives again (measured 2026-11-11; the user heard translations stop
  halfway and continue seconds later). So the input, and audioStreamEnd, only stop
  once Gemini's audible translation has gone quiet.
- Gemini's output never stops (250 ms chunks of digital silence while nobody
  speaks): long silence is skipped instead of played (OUTPUT_SILENCE_KEEP_MS), and
  "the old connection finished translating" means no *audible* audio for a while.
- Captions are sent by their own task, so translated audio never waits for a text
  stream; pauses in the middle of a sentence, a lagging output pump and slow sends
  are counted and logged (diagnostics).
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import random
import time
from collections import deque
from collections.abc import Awaitable, Callable
from typing import Any

from livekit import rtc

from audio import iter_pcm_for_gemini, make_audio_source, push_pcm_to_source
from captions import CaptionSegmenter, split_sentences
from config import (
    DIAGNOSTIC_LOG_INTERVAL_SEC,
    DRAIN_AFTER_SPEECH_SEC,
    DRAIN_IDLE_SEC,
    DRAIN_MAX_SEC,
    DRAIN_OPEN_IDLE_SEC,
    ECHO_TARGET_LANGUAGE,
    FATAL_RETRY_SEC,
    GATE_MAX_TAIL_SEC,
    GATE_PREROLL_MS,
    GATE_REPLY_IDLE_SEC,
    GATE_REPLY_OPEN_IDLE_SEC,
    GATE_REPLY_WAIT_SEC,
    GATE_RMS_THRESHOLD,
    GATE_TAIL_MS,
    GEMINI_CHUNK_MS,
    GEMINI_IDLE_TIMEOUT_SEC,
    GEMINI_INPUT_SAMPLE_RATE,
    GEMINI_KEEPALIVE_SEC,
    GEMINI_OUTPUT_SAMPLE_RATE,
    GEMINI_RECONNECT_BACKOFF_SEC,
    GOAWAY_SAFETY_SEC,
    MID_SENTENCE_PAUSE_SEC,
    OUTAGE_UNPUBLISH_SEC,
    OUTPUT_LAG_WARN_SEC,
    OUTPUT_SILENCE_KEEP_MS,
    QUOTA_RETRY_SEC,
    RECONNECT_BUFFER_SEC,
    RECONNECT_DRAIN_SEC,
    SLOW_SEND_SEC,
    SWITCH_QUIET_MS,
    SWITCH_RECONNECT_LEAD_SEC,
    SWITCH_RETRY_SEC,
    gemini_api_key,
    gemini_model,
)
from gemini_link import (
    GeminiError,
    GeminiLink,
    ServerEvent,
    build_setup_payload,
    classify_exception,
    redact,
)
from metrics import MetricsSink, SessionStats, SpeechDetector, is_silent
from source_language import SpeakerLanguage

logger = logging.getLogger("translator.session")

# (api_key=, setup=, label=) -> an open GeminiLink. Tests pass a fake.
LinkFactory = Callable[..., Awaitable[Any]]

SWITCH_QUIET_CHUNKS = max(1, round(SWITCH_QUIET_MS / GEMINI_CHUNK_MS))
RECONNECT_BUFFER_CHUNKS = max(1, round(RECONNECT_BUFFER_SEC * 1000 / GEMINI_CHUNK_MS))
GATE_PREROLL_CHUNKS = max(1, round(GATE_PREROLL_MS / GEMINI_CHUNK_MS))
GATE_TAIL_CHUNKS = max(1, round(GATE_TAIL_MS / GEMINI_CHUNK_MS))
# A speaker who was quiet this long and talks again "paused" (pause diagnostic).
SPEAKER_PAUSE_CHUNKS = max(1, round(1000 / GEMINI_CHUNK_MS))
# A speaker's pause explains a pause in the translation when the speaker started
# talking again after the translation stopped; or up to SPEAKER_PAUSE_LOOKBACK_SEC
# before, if the pause was short (the translation runs 2-3 s behind, so after a
# short pause the speaker is already talking again when the text from before the
# pause arrives). A long quiet that ended before the text arrived is the quiet
# before the speaker's turn, not a pause in the sentence.
SPEAKER_PAUSE_LOOKBACK_SEC = 2.0
SPEAKER_SHORT_PAUSE_SEC = 3.0

# 100 ms of silence: the keepalive for a connection that got no audio for a while.
SILENT_CHUNK = bytes(GEMINI_INPUT_SAMPLE_RATE * GEMINI_CHUNK_MS // 1000 * 2)

# Audible output after at least this long without any starts a new translated
# utterance (for latency measurement; output chunks are 250 ms, so one silent chunk
# inside speech does not count); an onset older than MAX_LATENCY_SEC is discarded.
OUTPUT_GAP_SEC = 0.6
MAX_LATENCY_SEC = 15.0


def build_setup(target_lang: str, handle: str | None = None) -> dict:
    """The setup message for the current model (GEMINI_MODEL) and target language."""
    return build_setup_payload(target_lang, model=gemini_model(), handle=handle)


class _LinkRun:
    """A connection in use. Its reader puts the server events in a queue so the
    output pump can play one connection's translation completely before the next."""

    def __init__(
        self, link: Any, on_handle: Callable[[str], None], on_change: Callable[[], None]
    ) -> None:
        self.link = link
        self.queue: asyncio.Queue[ServerEvent | None] = asyncio.Queue()
        self.ended = asyncio.Event()
        self.error: GeminiError | None = None
        self.go_away_deadline: float | None = None
        # Last translated audio that was not silence (draining waits on this: the
        # connection keeps sending silence after audioStreamEnd).
        self.last_audible_at = 0.0
        # Last time speech (a loud chunk, or kept audio) was sent to this connection:
        # its translation can still be on the way for a few seconds.
        self.last_loud_input_at = 0.0
        # When sending audio (re)started on this connection: its first audio, or the
        # first after a quiet spell (0 = none yet). Gemini sends nothing at all until
        # it gets audio, so the "no message" watchdog only counts from here.
        self.sending_since = 0.0
        # Last audio of any kind (speech or keepalive) sent on this connection.
        self.last_input_at = time.monotonic()
        # The last translated text piece left its sentence unfinished (as it
        # arrived, not as the output pump got to it): a connection that is replaced
        # should have finished its sentence by the time it is closed.
        self.sentence_open = False
        self._on_handle = on_handle
        self._on_change = on_change
        self.reader = asyncio.create_task(
            self._read(), name=f"gemini-read/{link.label}"
        )

    @property
    def label(self) -> str:
        return self.link.label

    async def _read(self) -> None:
        try:
            async for event in self.link.events():
                if event.resumption_handle:
                    self._on_handle(event.resumption_handle)
                if event.go_away_sec is not None and self.go_away_deadline is None:
                    self.go_away_deadline = time.monotonic() + event.go_away_sec
                    self._on_change()
                if event.audio and not all(is_silent(pcm) for pcm in event.audio):
                    self.last_audible_at = time.monotonic()
                if event.output_text:
                    parts = split_sentences(event.output_text)
                    if parts:
                        self.sentence_open = not parts[-1][1]
                self.queue.put_nowait(event)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            self.error = classify_exception(exc)
        finally:
            self.ended.set()
            self.queue.put_nowait(None)
            self._on_change()

    async def close(self) -> None:
        await self.link.close()
        if not self.ended.is_set():
            with contextlib.suppress(asyncio.TimeoutError):
                await asyncio.wait_for(self.ended.wait(), timeout=2.0)
        if not self.reader.done():
            self.reader.cancel()
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await self.reader


class GeminiSession:
    """Bridges one speaker's mic into one target-language translation track.

    - `start()` starts reading the speaker's audio and connecting to Gemini; the
      track `tx:<speaker>:<lang>` is published once Gemini is ready.
    - `update_track()` switches to a re-subscribed speaker track (e.g. after the
      agent reconnected to LiveKit).
    - `config_changed()` reconnects with the current key/model.
    - `aclose()` tears everything down. Idempotent.
    """

    def __init__(
        self,
        *,
        room: rtc.Room,
        speaker_identity: str,
        speaker_track: rtc.RemoteAudioTrack,
        target_lang: str,
        link_factory: LinkFactory | None = None,
        metrics: MetricsSink | None = None,
        source_language: SpeakerLanguage | None = None,
    ) -> None:
        self._room = room
        self._speaker_identity = speaker_identity
        self._track = speaker_track
        self._target_lang = target_lang
        self._link_factory: LinkFactory = link_factory or GeminiLink.open
        self._metrics = metrics or MetricsSink(None)
        self.track_name = f"tx:{speaker_identity}:{target_lang}"
        # Short name for logs: the console cuts long words such as the track name
        # (its end, the language, was unreadable in the 2026-11-11 logs).
        self._label = f"{speaker_identity[:8]}>{target_lang}"

        self._audio_source = make_audio_source()
        # Caption state: whether the last caption left a sentence open (captions.py).
        self._captions = CaptionSegmenter()
        # The speaker's detected language, shared by all of the speaker's sessions
        # (the router passes one per speaker; source_language.py).
        self._source_language = source_language or SpeakerLanguage()
        self._local_track: rtc.LocalAudioTrack | None = None
        self._track_sid: str | None = None

        self.stats = SessionStats()
        self.state = "starting"  # starting | active | reconnecting | suspended | closed
        self._speech = SpeechDetector()
        self._last_audible_out_at = 0.0
        self._silence_ms = 0.0  # translated silence played in a row
        # Diagnostics: when the last translated text piece arrived and whether it
        # left its sentence unfinished; when audioStreamEnd was last sent; when each
        # kind of warning was last logged.
        self._text_at = 0.0
        self._text_open = False
        # That text arrived while the input to Gemini was stopped: Gemini was still
        # translating when audioStreamEnd went out.
        self._text_cut = False
        # When the input last stopped (audioStreamEnd), whether that stop was forced
        # while Gemini was still speaking (GATE_MAX_TAIL_SEC), and when speech was
        # first sent again after it.
        self._stream_end_at = 0.0
        self._stream_end_forced = False
        self._stream_resumed_at = 0.0
        # When the speaker last started talking again after at least a second of
        # quiet, and how long that quiet was (tells a speaker's own pause from a
        # translation that stalled while they kept talking).
        self._speech_resumed_at = 0.0
        self._speech_pause_sec = 0.0
        self._warned_at: dict[str, float] = {}
        # Last time speech was sent (a loud chunk, or kept audio with speech in it).
        self._last_speech_sent_at = 0.0
        self._pending_speech = False  # the kept audio has speech in it

        self._handle: str | None = None
        self._link_count = 0
        self._runs: set[_LinkRun] = set()
        self._input_run: _LinkRun | None = None
        self._next_run: _LinkRun | None = None
        self._switch_deadline = 0.0
        self._switched = asyncio.Event()
        self._pending: deque[bytes] = deque(maxlen=RECONNECT_BUFFER_CHUNKS)
        self._output_runs: asyncio.Queue[_LinkRun] = asyncio.Queue()

        self._wake = asyncio.Event()
        self._config_changed = asyncio.Event()
        self._closed = asyncio.Event()
        self._suspended_kind: str | None = None
        self._fatal_streak = 0
        # Captions wait here for their own task (_pump_captions): translated audio
        # must never wait for a text stream to be sent.
        self._caption_queue: asyncio.Queue[tuple[str, dict[str, str]]] = asyncio.Queue()
        self._caption_task: asyncio.Task | None = None
        self._outage_task: asyncio.Task | None = None
        self._input_task: asyncio.Task | None = None
        self._tasks: list[asyncio.Task] = []

    # --- Public API ---------------------------------------------------------

    @property
    def published(self) -> bool:
        return self._track_sid is not None

    @property
    def speaker_track(self) -> rtc.RemoteAudioTrack:
        return self._track

    async def start(self) -> None:
        logger.info("starting translation %s", self._label)
        self._caption_task = asyncio.create_task(
            self._pump_captions(), name=f"captions/{self.track_name}"
        )
        self._input_task = asyncio.create_task(
            self._pump_input(self._track), name=f"input/{self.track_name}"
        )
        self._tasks = [
            asyncio.create_task(self._supervise(), name=f"supervise/{self.track_name}"),
            asyncio.create_task(self._pump_output(), name=f"output/{self.track_name}"),
        ]

    def update_track(self, track: rtc.RemoteAudioTrack) -> None:
        """The speaker's mic was re-subscribed: read the new track from now on."""
        if track is self._track or self._closed.is_set():
            return
        self._track = track
        if self._input_task is not None:
            self._input_task.cancel()
        self._input_task = asyncio.create_task(
            self._pump_input(track), name=f"input/{self.track_name}"
        )
        logger.info("speaker track changed for %s; reading the new track", self._label)

    def config_changed(self) -> None:
        """The Gemini key or model changed: reconnect (or retry now if suspended)."""
        self._config_changed.set()
        self._wake.set()

    async def aclose(self) -> None:
        if self._closed.is_set():
            return
        self._closed.set()
        self.state = "closed"
        self._wake.set()

        tasks = [
            t
            for t in (
                self._input_task,
                self._outage_task,
                self._caption_task,
                *self._tasks,
            )
            if t is not None
        ]
        for task in tasks:
            task.cancel()
        for task in tasks:
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await task
        self._tasks.clear()
        for run in list(self._runs):
            await run.close()
        self._runs.clear()

        # Finish an unfinished caption so a later session for the same speaker and
        # language starts a new segment instead of continuing this one.
        await self._unpublish("translation closed")
        await self._flush_captions()
        with contextlib.suppress(Exception):
            await self._audio_source.aclose()

        summary = self.stats.summary()
        logger.info("closed translation %s: %s", self._label, summary)
        self._metrics.write("session_closed", **self._ids(), **summary)

    # --- Connections ----------------------------------------------------------

    def _ids(self) -> dict[str, str]:
        return {
            "room": str(getattr(self._room, "name", "") or ""),
            "speaker": self._speaker_identity,
            "target": self._target_lang,
        }

    def _on_handle(self, handle: str) -> None:
        self._handle = handle

    async def _open_run(self) -> _LinkRun:
        resuming = self._handle is not None
        setup = build_setup(self._target_lang, self._handle)
        self._link_count += 1
        label = f"{self._label}#{self._link_count}"
        link = await self._link_factory(
            api_key=gemini_api_key(), setup=setup, label=label
        )
        self.stats.links_opened += 1
        if resuming:
            self.stats.resumed += 1
        logger.info(
            "Gemini connected %s (model=%s, resumed=%s, echoTargetLanguage=%s)",
            label,
            setup["setup"]["model"],
            resuming,
            ECHO_TARGET_LANGUAGE,
        )
        run = _LinkRun(link, self._on_handle, self._wake.set)
        self._runs.add(run)
        return run

    async def _supervise(self) -> None:
        """Keep one connection serving this translation until the session closes."""
        failures = 0
        while not self._closed.is_set():
            if self._suspended_kind is not None:
                await self._wait(self._retry_delay(), self._config_changed)
                if self._closed.is_set():
                    return
            self._config_changed.clear()
            try:
                run = await self._open_run()
            except GeminiError as err:
                if err.kind == "session_not_found" and self._handle is not None:
                    self.stats.resume_failed += 1
                    self._handle = None
                    logger.info(
                        "%s: could not resume (%s); starting a fresh session",
                        self._label,
                        err.reason,
                    )
                    continue
                if err.fatal:
                    await self._suspend(err)
                    continue
                failures += 1
                self.state = "reconnecting"
                self.stats.last_error = err.reason
                self._start_outage(err.reason)
                delay = GEMINI_RECONNECT_BACKOFF_SEC[
                    min(failures, len(GEMINI_RECONNECT_BACKOFF_SEC)) - 1
                ]
                delay += random.uniform(0, delay * 0.2)
                logger.warning(
                    "Gemini connect failed for %s (attempt %d): %s; retrying in %.1fs",
                    self._label,
                    failures,
                    redact(err),
                    delay,
                )
                await self._wait(delay, self._config_changed)
                continue
            failures = 0
            self._recovered()
            await self._publish()
            self._output_runs.put_nowait(run)
            self._input_run = run
            self._wake.set()  # flush audio kept during the reconnect promptly
            await self._serve(run)

    async def _serve(self, run: _LinkRun) -> None:
        """Watch the current connection: goAway, end, silence, key change."""
        while not self._closed.is_set():
            self._wake.clear()
            if run.ended.is_set():
                await self._on_run_ended(run)
                return
            if self._config_changed.is_set():
                logger.info(
                    "%s: Gemini key or model changed; reconnecting", self._label
                )
                await self._retire(run)
                return
            if run.go_away_deadline is not None:
                next_run = await self._switch(run)
                if next_run is None:
                    return
                run = next_run
                continue
            now = time.monotonic()
            # Gemini says nothing until it hears speech (measured: not a word for a
            # connection that got only silence), so only count its silence since
            # speech was sent, and only while the speaker is still talking (the
            # 2026-11-11 long tests reconnected connections the moment their speaker
            # started talking, and right after goAway switches, when the new
            # connection got only the quiet end of the last sentence).
            silent_since = max(run.link.last_message_at, run.sending_since)
            if (
                run.sending_since
                and now - silent_since > GEMINI_IDLE_TIMEOUT_SEC
                and now - self._last_speech_sent_at < GEMINI_IDLE_TIMEOUT_SEC / 2
            ):
                logger.warning(
                    "%s: no message from Gemini for %.0fs; reconnecting",
                    self._label,
                    now - silent_since,
                )
                run.error = run.error or GeminiError(
                    "timeout", "no message from Gemini"
                )
                if self._input_run is run:
                    self._input_run = None
                await run.close()
                continue
            if now - run.last_input_at >= GEMINI_KEEPALIVE_SEC:
                # Quiet speaker: keep Gemini from closing the connection for
                # inactivity. Not "sending" for the watchdog: Gemini does not answer
                # silence.
                run.last_input_at = now
                self.stats.keepalives += 1
                with contextlib.suppress(Exception):
                    await run.link.send_audio(SILENT_CHUNK)
            if not self.published:
                await (
                    self._publish()
                )  # an earlier publish failed (e.g. LiveKit reconnecting)
            with contextlib.suppress(asyncio.TimeoutError):
                await asyncio.wait_for(self._wake.wait(), timeout=1.0)

    async def _on_run_ended(self, run: _LinkRun) -> None:
        if self._input_run is run:
            self._input_run = None
        self._runs.discard(run)
        err = run.error
        if err is not None and err.fatal:
            await self._suspend(err)
            return
        if err is not None and err.kind == "session_not_found":
            self._handle = None
        self.stats.unexpected_drops += 1
        why = err.reason if err is not None else "Gemini closed the connection"
        logger.warning(
            "Gemini connection %s ended (%s); reconnecting",
            run.label,
            redact(err) if err else why,
        )
        self._metrics.write(
            "drop",
            **self._ids(),
            reason=err.kind if err else "closed",
            code=err.code if err else None,
            detail=(err.detail if err else "")[:300],
        )
        self.state = "reconnecting"
        self.stats.last_error = why
        self._start_outage(why)

    async def _retire(self, run: _LinkRun) -> None:
        """Stop using a working connection (key/model changed)."""
        if self._input_run is run:
            self._input_run = None
        with contextlib.suppress(Exception):
            await run.link.end_audio_stream()
        await run.close()
        self._runs.discard(run)

    async def _switch(self, old: _LinkRun) -> _LinkRun | None:
        """goAway: open the next connection now, move input at a pause, let the old
        connection finish. Returns the connection to serve next, or None when no next
        connection could be opened in time (the old one is then closed at a pause and
        the supervisor reconnects at once)."""
        self.stats.go_aways += 1
        assert old.go_away_deadline is not None
        deadline = old.go_away_deadline - GOAWAY_SAFETY_SEC
        left = old.go_away_deadline - time.monotonic()
        logger.info(
            "%s: goAway (%.1fs left); preparing the next connection", old.label, left
        )
        self._metrics.write("go_away", **self._ids(), time_left=round(left, 1))

        new = await self._open_next_connection(old, deadline)
        if new is None:
            await self._close_for_reconnect(old, deadline)
            return None

        # Move input to the new connection at a pause (the input pump checks), or at
        # the deadline / when the old connection ends.
        self._next_run = new
        self._switch_deadline = deadline
        self._switched.clear()
        at_pause = True
        while not self._switched.is_set():
            remaining = deadline - time.monotonic()
            if remaining <= 0 or old.ended.is_set() or self._closed.is_set():
                at_pause = False
                self._take_next_run()
                break
            with contextlib.suppress(asyncio.TimeoutError):
                await asyncio.wait_for(
                    self._switched.wait(), timeout=min(remaining, 0.5)
                )
        self.stats.planned_switches += 1
        self._output_runs.put_nowait(new)  # plays after the old connection's output

        # The old connection translates what it already heard, then closes.
        switched_at = time.monotonic()
        # Never past the server's own cut-off (it aborts the old connection then).
        drain_until = min(switched_at + DRAIN_MAX_SEC, old.go_away_deadline - 0.5)
        drain_end = await self._drain(old, switched_at, drain_until)
        drain_sec = time.monotonic() - switched_at
        await old.close()
        self._runs.discard(old)
        mid_sentence = self._note_switch_end(old, drain_end)
        logger.info(
            "%s: switched to %s at %s%s",
            old.label,
            new.label,
            "a pause" if at_pause else "the deadline",
            " (the old connection stopped in the middle of a sentence)"
            if mid_sentence
            else "",
        )
        self._metrics.write(
            "switch",
            **self._ids(),
            at_pause=at_pause,
            mode="overlap",
            mid_sentence=mid_sentence,
            drain=drain_end,
            drain_sec=round(drain_sec, 2),
        )
        return new

    async def _open_next_connection(
        self, old: _LinkRun, deadline: float
    ) -> _LinkRun | None:
        """The next connection for a goAway switch. Gemini may refuse the extra
        connection for a while (the 2026-11-11 long test: several translations got
        goAway at the same moment and some extra connections hit the free-tier quota),
        so keep trying every SWITCH_RETRY_SEC while there is still time for a
        reconnect before the server's cut-off."""
        while True:
            try:
                return await self._open_run()
            except GeminiError as err:
                if err.kind == "session_not_found" and self._handle is not None:
                    self.stats.resume_failed += 1
                    self._handle = None
                    continue
                self._metrics.write(
                    "switch_retry",
                    **self._ids(),
                    kind=err.kind,
                    code=err.code,
                    detail=err.detail[:300],
                )
                too_late = (
                    time.monotonic() + SWITCH_RETRY_SEC
                    > deadline - SWITCH_RECONNECT_LEAD_SEC
                )
                if old.ended.is_set() or self._closed.is_set() or too_late:
                    logger.warning(
                        "%s: could not open the next connection (%s); closing the old "
                        "one at a pause and reconnecting",
                        old.label,
                        redact(err),
                    )
                    return None
                logger.info(
                    "%s: next connection failed (%s); retrying in %.0fs",
                    old.label,
                    redact(err),
                    SWITCH_RETRY_SEC,
                )
                await self._wait(SWITCH_RETRY_SEC, self._config_changed)

    async def _close_for_reconnect(self, old: _LinkRun, deadline: float) -> None:
        """No next connection: close the old one ourselves at a pause (at the latest
        just before the cut-off) instead of letting the server abort it, so it can
        finish translating what it heard. Audio from then on is kept (the pending
        buffer) and sent to the connection the supervisor opens right after."""
        latest = deadline - RECONNECT_DRAIN_SEC
        while not old.ended.is_set() and not self._closed.is_set():
            if (
                self._speech.quiet_chunks >= SWITCH_QUIET_CHUNKS
                or time.monotonic() >= latest
            ):
                break
            await asyncio.sleep(0.1)
        at_pause = self._speech.quiet_chunks >= SWITCH_QUIET_CHUNKS
        if self._input_run is old:
            self._input_run = None
        started = time.monotonic()
        drain_until = min(started + RECONNECT_DRAIN_SEC, old.go_away_deadline - 0.5)
        drain_end = await self._drain(old, started, drain_until)
        await old.close()
        self._runs.discard(old)
        self.stats.reconnect_switches += 1
        self._metrics.write(
            "switch",
            **self._ids(),
            at_pause=at_pause,
            mode="reconnect",
            mid_sentence=self._note_switch_end(old, drain_end),
            drain=drain_end,
            drain_sec=round(time.monotonic() - started, 2),
        )

    def _note_switch_end(self, old: _LinkRun, drain_end: str) -> bool:
        """Was the replaced connection closed while it was still in the middle of
        a sentence? It is given time (and silence) to finish translating what it
        heard; the old way (audioStreamEnd at the switch) held the last words back
        and they were lost with the connection. Only a connection that had not
        gone quiet yet counts (the drain ran out of time, or the server closed it):
        one that went quiet with its last sentence unfinished had its time - mostly
        a translation without a full stop, or the speaker paused mid-sentence and
        the next connection goes on with it (an "open ending", see
        _note_stream_end)."""
        if not old.sentence_open:
            return False
        if drain_end == "done":
            self.stats.open_endings += 1
            return False
        self.stats.switches_mid_sentence += 1
        return True

    async def _drain(self, old: _LinkRun, since: float, until: float) -> str:
        """`old` gets no more of the speaker's audio (since `since`): let it finish
        translating what it heard, until `until` at the latest. It is sent silence
        meanwhile, not audioStreamEnd: Gemini's output follows its input, and a
        connection whose input stops holds back the end of the translation until
        audio arrives again (measured 2026-11-11) - which never happens for a
        connection that is about to be closed, so the last words were lost.
        Returns how it ended: "done" (finished translating), "timeout" (`until`
        came first) or "ended" (the connection or the session closed)."""
        while not old.ended.is_set() and not self._closed.is_set():
            now = time.monotonic()
            if self._drained(old, since, now):
                return "done"
            if now >= until:
                return "timeout"
            with contextlib.suppress(Exception):
                await old.link.send_audio(SILENT_CHUNK)
            await asyncio.sleep(GEMINI_CHUNK_MS / 1000)
        return "ended"

    @staticmethod
    def _drained(old: _LinkRun, since: float, now: float) -> bool:
        """The old connection (no more input since `since`) has translated what it
        heard: no audible output for DRAIN_IDLE_SEC (DRAIN_OPEN_IDLE_SEC while its
        last text left the sentence unfinished: Gemini pauses mid-sentence too) and
        the last speech it was sent is DRAIN_AFTER_SPEECH_SEC old (its translation
        lags a few seconds)."""
        idle = DRAIN_OPEN_IDLE_SEC if old.sentence_open else DRAIN_IDLE_SEC
        return (
            now - max(old.last_audible_at, since) >= idle
            and now - old.last_loud_input_at >= DRAIN_AFTER_SPEECH_SEC
        )

    def _take_next_run(self) -> None:
        new = self._next_run
        if new is None:
            return
        self._input_run = new
        self._next_run = None
        self._switched.set()

    async def _wait(self, timeout: float, event: asyncio.Event) -> None:
        with contextlib.suppress(asyncio.TimeoutError):
            await asyncio.wait_for(event.wait(), timeout=timeout)

    # --- Outages and errors ---------------------------------------------------

    def _start_outage(self, why: str) -> None:
        if self._outage_task is None and not self._closed.is_set():
            self._outage_task = asyncio.create_task(self._unpublish_after_outage(why))

    async def _unpublish_after_outage(self, why: str) -> None:
        await asyncio.sleep(OUTAGE_UNPUBLISH_SEC)
        if self.published:
            self.stats.outage_unpublishes += 1
            await self._unpublish(
                f"Gemini connection not back after {OUTAGE_UNPUBLISH_SEC:.0f}s: {why}"
            )

    def _end_outage(self) -> None:
        if self._outage_task is not None:
            self._outage_task.cancel()
            self._outage_task = None

    def _recovered(self) -> None:
        self._end_outage()
        if self._suspended_kind is not None:
            logger.info("translation %s works again", self._label)
            self._metrics.write("recovered", **self._ids())
        self._suspended_kind = None
        self._fatal_streak = 0
        self.state = "active"

    def _retry_delay(self) -> float:
        """How long to stay suspended before trying again: quota errors are usually
        per-minute limits, so they are retried sooner (QUOTA_RETRY_SEC, growing with
        each failure in a row); other errors (a bad key, no permission, unknown
        model) need a fix, so FATAL_RETRY_SEC (or a key/model change) applies."""
        if self._suspended_kind == "quota":
            index = min(self._fatal_streak, len(QUOTA_RETRY_SEC)) - 1
            return QUOTA_RETRY_SEC[max(0, index)]
        return FATAL_RETRY_SEC

    async def _suspend(self, err: GeminiError) -> None:
        """An error retrying soon cannot fix: stop translating (listeners hear the
        original voice), retry after a while (`_retry_delay`) or when the key/model
        changes."""
        self.stats.fatal_errors += 1
        self.stats.last_error = err.reason
        first = self._suspended_kind != err.kind
        self._fatal_streak = 1 if first else self._fatal_streak + 1
        self._suspended_kind = err.kind
        self.state = "suspended"
        self._input_run = None
        self._pending.clear()
        self._end_outage()
        message = (
            "translation %s stopped: %s (%s). Listeners hear the original voice; "
            "retrying in %.0fs or when the Gemini key/model changes"
        )
        args = (
            self._label,
            err.reason,
            err.detail or err.kind,
            self._retry_delay(),
        )
        if first:
            logger.error(message, *args)
        else:
            logger.warning(message, *args)
        # The detail is Gemini's own close reason (e.g. which quota), already redacted.
        self._metrics.write(
            "fatal",
            **self._ids(),
            kind=err.kind,
            code=err.code,
            detail=err.detail[:300],
        )
        await self._unpublish(err.reason)

    # --- Track ------------------------------------------------------------------

    async def _publish(self) -> None:
        if self._track_sid or self._closed.is_set():
            return
        try:
            track = rtc.LocalAudioTrack.create_audio_track(
                self.track_name, self._audio_source
            )
            options = rtc.TrackPublishOptions(source=rtc.TrackSource.SOURCE_MICROPHONE)
            pub = await self._room.local_participant.publish_track(track, options)
        except Exception as exc:
            logger.warning("could not publish %s yet: %s", self._label, exc)
            return
        self._local_track = track
        self._track_sid = pub.sid
        # Routing is keyed off the track NAME ("tx:<speaker>:<lang>"), which the
        # frontend parses (parseTranslationTrackName() in src/lib/listening.ts).
        logger.info("published translator track %s (sid=%s)", self._label, pub.sid)
        self._metrics.write("published", **self._ids())

    async def _unpublish(self, why: str) -> None:
        if self._captions.pause():
            self._queue_caption("", final=True)
        sid = self._track_sid
        if not sid:
            return
        self._track_sid = None
        self._local_track = None
        try:
            await self._room.local_participant.unpublish_track(sid)
        except Exception as exc:
            logger.debug("unpublish failed for %s: %s", sid, exc)
        logger.info("unpublished translator track %s (%s)", self._label, why)
        self._metrics.write("unpublished", **self._ids(), why=why)

    # --- Audio in -----------------------------------------------------------------

    def _reply_finished(self, run: _LinkRun | None, now: float) -> str | None:
        """The speaker has been quiet for GATE_TAIL_MS: may the input stop now?
        Only once Gemini has finished speaking the translation of what it heard
        (config.py GATE_REPLY_IDLE_SEC explains why). Returns why it may, or None
        while Gemini may still be speaking:

        - "quiet": its audible translation has been quiet for GATE_REPLY_IDLE_SEC
          (GATE_REPLY_OPEN_IDLE_SEC while its last text left the sentence
          unfinished);
        - "no_reply": none came for GATE_REPLY_WAIT_SEC after the last speech this
          connection was sent (a noise, or nothing to say);
        - "max_tail": GATE_MAX_TAIL_SEC passed and it is still speaking - the stop
          is forced;
        - "no_link": there is no connection, so nothing to wait for (the kept audio
          reopens the gate when a connection is back)."""
        if run is None:
            return "no_link"
        since_speech = now - run.last_loud_input_at
        if since_speech >= GATE_MAX_TAIL_SEC:
            return "max_tail"
        if run.last_audible_at <= run.last_loud_input_at:
            # No translated audio since the last speech went in.
            return "no_reply" if since_speech >= GATE_REPLY_WAIT_SEC else None
        # Gemini also pauses in the middle of a sentence: while its last text left
        # the sentence unfinished, wait longer before calling the translation done.
        idle = GATE_REPLY_OPEN_IDLE_SEC if run.sentence_open else GATE_REPLY_IDLE_SEC
        return "quiet" if now - run.last_audible_at >= idle else None

    def _note_stream_end(self, run: _LinkRun, now: float, *, forced: bool) -> None:
        """The input to Gemini stops here (audioStreamEnd went out).

        Normally Gemini has finished by now (_reply_finished). When its last text
        left a sentence unfinished all the same, that is an "open ending": mostly a
        translation that just has no full stop at its end (the 3-minute test of
        2026-11-11: every turn of one Chinese->English translation), and the
        speaker's next words start a new sentence. It is noted here, when it
        happens, so a report of "the sentence was cut off" can be matched by time.

        A forced stop (GATE_MAX_TAIL_SEC) is different: Gemini was still speaking,
        and what it had not said yet waits until audio is sent again."""
        self._stream_end_at = now
        self._stream_end_forced = forced
        if forced:
            self._warn(
                "forced_stream_end",
                "Gemini was still translating %.0fs after the speech; the input "
                "stops anyway, the rest comes when audio is sent again",
                GATE_MAX_TAIL_SEC,
                open=run.sentence_open,
            )
        elif run.sentence_open:
            self.stats.open_endings += 1
            logger.info(
                "%s: the translation went quiet without ending its sentence "
                "(%.1fs ago); the input stops",
                self._label,
                now - run.last_audible_at,
            )

    def _input_stopped(self, at: float) -> bool:
        """Was the input to Gemini stopped at that moment (audioStreamEnd sent
        and no speech sent since)?"""
        ended = self._stream_end_at
        return (
            bool(ended) and ended <= at and not (ended < self._stream_resumed_at <= at)
        )

    async def _pump_input(self, track: rtc.RemoteAudioTrack) -> None:
        """Speaker audio (100 ms chunks) -> the current connection; kept in a short
        buffer while there is none.

        Only speech and the time Gemini needs to answer it are sent (2026-11-11,
        agreed with the user): a chunk at least GATE_RMS_THRESHOLD loud opens the
        gate and the GATE_PREROLL_MS before it is sent too; the gate closes with
        audioStreamEnd once the speaker has been quiet for GATE_TAIL_MS and Gemini
        has finished speaking the translation (_reply_finished). Silence after that
        is not sent at all: every translation used to stream about 25 input tokens
        per second even when nobody spoke, and six of them hit the free-tier quota."""
        sent = 0
        gate_open = False
        quiet_run = GATE_TAIL_CHUNKS
        speaker_quiet = 0  # quiet chunks actually heard in a row (pause diagnostic)
        preroll: deque[bytes] = deque(maxlen=GATE_PREROLL_CHUNKS)
        try:
            async for pcm in iter_pcm_for_gemini(track):
                if self._closed.is_set():
                    return
                now = time.monotonic()
                self.stats.audio_chunks_in += 1
                _loud, onset = self._speech.feed(pcm)
                if onset:
                    self.stats.latency.onset(now)
                if self._next_run is not None and (
                    self._speech.quiet_chunks >= SWITCH_QUIET_CHUNKS
                    or now >= self._switch_deadline
                ):
                    self._take_next_run()

                run = self._input_run
                if run is not None and run.ended.is_set():
                    run = None
                is_loud = self._speech.last_rms >= GATE_RMS_THRESHOLD
                if is_loud and speaker_quiet >= SPEAKER_PAUSE_CHUNKS:
                    self._speech_resumed_at = now
                    self._speech_pause_sec = speaker_quiet * GEMINI_CHUNK_MS / 1000
                speaker_quiet = 0 if is_loud else speaker_quiet + 1
                quiet_run = 0 if is_loud else quiet_run + 1
                end_stream = False
                end_reason: str | None = None
                if gate_open:
                    to_send = [pcm]
                    if quiet_run >= GATE_TAIL_CHUNKS:
                        end_reason = self._reply_finished(run, now)
                        if end_reason is not None:
                            gate_open = False
                            end_stream = True
                elif quiet_run == 0:
                    gate_open = True
                    to_send = [*preroll, pcm]
                    preroll.clear()
                    self.stats.gate_opens += 1
                else:
                    preroll.append(pcm)
                    to_send = []

                loud = bool(to_send) and quiet_run == 0
                if run is None:
                    # No connection right now: keep what would have been sent (at
                    # most RECONNECT_BUFFER_SEC) for the next one.
                    self._pending.extend(to_send)
                    self._pending_speech = self._pending_speech or loud
                    continue
                if not to_send and not self._pending:
                    continue
                try:
                    # Speech (not just the quiet pre-roll or tail): Gemini answers
                    # it, while it never answers silence.
                    speech = self._pending_speech or loud
                    send_started = time.monotonic()
                    while self._pending:
                        await run.link.send_audio(self._pending[0])
                        self._pending.popleft()
                    self._pending_speech = False
                    for chunk in to_send:
                        await run.link.send_audio(chunk)
                    took = time.monotonic() - send_started
                    if took >= SLOW_SEND_SEC:
                        self.stats.slow_audio_sends += 1
                        self._warn(
                            "slow_audio_send",
                            "sending audio to Gemini took %.1fs",
                            took,
                            sec=round(took, 2),
                        )
                    if speech:
                        if (
                            not run.sending_since
                            or now - self._last_speech_sent_at > GEMINI_IDLE_TIMEOUT_SEC
                        ):
                            run.sending_since = now
                        self._last_speech_sent_at = now
                        run.last_loud_input_at = now
                        if self._stream_resumed_at < self._stream_end_at:
                            self._stream_resumed_at = now
                        if not gate_open:
                            # Speech said while there was no connection just went
                            # out (the gate closed meanwhile, or would close now):
                            # keep sending until Gemini has answered it, like after
                            # any speech.
                            gate_open = True
                            end_stream = False
                    run.last_input_at = now
                    if end_stream:
                        await run.link.end_audio_stream()
                        self.stats.stream_ends += 1
                        self._note_stream_end(run, now, forced=end_reason == "max_tail")
                except Exception:
                    # The connection broke: keep the audio for the next one; the
                    # supervisor notices that the connection ended.
                    self._pending.extend(to_send)
                    self._pending_speech = self._pending_speech or loud
                    if self._input_run is run:
                        self._input_run = None
                    continue
                self.stats.audio_chunks_sent += len(to_send)
                sent += len(to_send)
                if sent and (sent in (1, 10) or sent % 600 < len(to_send)):
                    logger.info("gemini <- %s chunks=%d (mic in)", self._label, sent)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.warning("reading %s's audio failed: %s", self._speaker_identity, exc)

    # --- Audio and captions out ---------------------------------------------------

    async def _pump_output(self) -> None:
        """Translated audio + captions from one connection after another, in order."""
        while not self._closed.is_set():
            run = await self._output_runs.get()
            while True:
                event = await run.queue.get()
                if event is None:
                    break
                await self._handle_event(event)

    async def _play(self, pcm: bytes, silent: bool) -> None:
        """Play one translated audio chunk. Silence beyond OUTPUT_SILENCE_KEEP_MS in
        a row is skipped; audible audio after a gap ends a latency measurement."""
        if silent:
            self._silence_ms += len(pcm) / 2 / GEMINI_OUTPUT_SAMPLE_RATE * 1000
            if self._silence_ms > OUTPUT_SILENCE_KEEP_MS:
                self.stats.silent_chunks_skipped += 1
                return
        else:
            self._silence_ms = 0.0
        await push_pcm_to_source(self._audio_source, pcm)
        self.stats.audio_chunks_out += 1
        if self.stats.audio_chunks_out in (1, 100):
            logger.info(
                "gemini -> %s audio chunks=%d", self._label, self.stats.audio_chunks_out
            )
        if silent:
            return
        now = time.monotonic()
        new_utterance = now - self._last_audible_out_at >= OUTPUT_GAP_SEC
        self._last_audible_out_at = now
        if new_utterance:
            latency = self.stats.latency.output_audio(now)
            if latency is not None:
                if latency > MAX_LATENCY_SEC:
                    self.stats.latency.samples.pop()
                else:
                    self._metrics.write("latency", **self._ids(), sec=round(latency, 2))

    def _warn(self, kind: str, message: str, *args: object, **fields: object) -> None:
        """A diagnostic warning, at most one of each kind per
        DIAGNOSTIC_LOG_INTERVAL_SEC for this translation (counters count them all)."""
        now = time.monotonic()
        if now - self._warned_at.get(kind, -1e9) < DIAGNOSTIC_LOG_INTERVAL_SEC:
            return
        self._warned_at[kind] = now
        logger.warning("%s: " + message, self._label, *args)
        self._metrics.write(kind, **self._ids(), **fields)

    def _note_text_gap(self, arrived: float) -> None:
        """Diagnostic (the 2026-11-11 hands-on tests heard "你聽…(a few s)…得到我嗎"):
        a translated text piece that arrives MID_SENTENCE_PAUSE_SEC or more after the
        previous one, while that one left its sentence unfinished, means the
        translation stopped in the middle of a sentence (text and audio arrive
        together). Arrival times are compared, so a slow output pump does not count,
        and an empty transcription in between (Gemini sends those while it has
        nothing to say) does not hide the pause. Three kinds, told apart in the log:

        - held_back: the input to Gemini was stopped (audioStreamEnd) while Gemini
          had not finished the sentence, and the rest came later - what the user
          heard; the gate is built to prevent it (_reply_finished). Counted when
          Gemini was still translating after the input stopped (the unfinished
          text arrived after audioStreamEnd), when the stop was forced
          (GATE_MAX_TAIL_SEC), or when the rest came although no new speech had
          been sent;
        - speaker_pause: the speaker paused in the middle of the sentence;
        - stall: the speaker kept talking - Gemini (it waits about 2 s now and
          then, e.g. for the verb at the end of a Japanese sentence) or the agent
          itself (see "the agent stood still").

        Not a pause: Gemini had gone quiet, so the input was stopped, and this text
        answers what the speaker said next. The sentence before it just had no
        full stop (an open ending, _note_stream_end)."""
        gap = arrived - self._text_at
        if not (self._text_at and self._text_open and gap >= MID_SENTENCE_PAUSE_SEC):
            return
        ended = self._stream_end_at
        # The input was stopped while this sentence was unfinished: after the
        # unfinished text, or already before it arrived.
        stopped = (
            bool(ended)
            and ended <= arrived
            and (self._text_cut or ended > self._text_at)
        )
        new_speech = stopped and ended < self._stream_resumed_at <= arrived
        if new_speech and not self._text_cut and not self._stream_end_forced:
            return
        self.stats.mid_sentence_pauses += 1
        resumed = self._speech_resumed_at
        if stopped:
            kind = "held_back"
            self.stats.held_back_endings += 1
            detail = (
                "the input to Gemini had stopped "
                f"{max(0.0, arrived - ended):.1f}s before it went on"
                + (
                    ", while Gemini was still translating"
                    if self._text_cut or self._stream_end_forced
                    else ""
                )
                + ("" if new_speech else "; no new speech had been sent")
            )
        elif resumed and (
            resumed > self._text_at
            or (
                resumed >= self._text_at - SPEAKER_PAUSE_LOOKBACK_SEC
                and self._speech_pause_sec <= SPEAKER_SHORT_PAUSE_SEC
            )
        ):
            kind = "speaker_pause"
            detail = f"the speaker had paused {self._speech_pause_sec:.1f}s"
        else:
            kind = "stall"
            quiet = self._speech.quiet_chunks * GEMINI_CHUNK_MS / 1000
            detail = (
                "the speaker kept talking"
                if quiet < 1.0
                else f"the speaker had stopped talking {quiet:.1f}s before"
            )
        log = logger.info if kind == "speaker_pause" else logger.warning
        log(
            "%s: translation paused %.1fs in the middle of a sentence (%s)",
            self._label,
            gap,
            detail,
        )
        self._metrics.write(
            "mid_sentence_pause", **self._ids(), sec=round(gap, 2), kind=kind
        )

    async def _handle_event(self, event: ServerEvent) -> None:
        self.stats.tokens_in += event.tokens_in
        self.stats.tokens_out += event.tokens_out
        arrived = event.received_at or time.monotonic()
        silence = [is_silent(pcm) for pcm in event.audio]

        # How far behind Gemini this pump is (only for messages that are heard or
        # read: skipped silence costs no time). Audio is paced by LiveKit's audio
        # source, so a burst from Gemini shows up here too.
        if event.output_text or not all(silence):
            lag = time.monotonic() - arrived
            if lag > self.stats.max_output_lag:
                self.stats.max_output_lag = lag
            if lag >= OUTPUT_LAG_WARN_SEC:
                self._warn(
                    "output_lag",
                    "translated audio is going out %.1fs after Gemini sent it",
                    lag,
                    sec=round(lag, 2),
                )

        for pcm, silent in zip(event.audio, silence, strict=True):
            await self._play(pcm, silent)

        # Speaker's own words: only the detected language is used (source_lang), and
        # only for a speaker who chose no language. It is a vote shared with the
        # speaker's other sessions (source_language.py).
        if event.input_language and self._source_language.report(event.input_language):
            logger.info(
                "source language of %s is now %s (detected by %s: %s)",
                self._speaker_identity[:8],
                self._source_language.current or "unknown",
                self._label,
                event.input_language,
            )

        # Translated transcript -> lk.translation captions, one segment per sentence
        # (captions.py decides `final`). They are queued: sending never delays audio.
        if event.output_text is not None:
            if event.output_text:
                self._note_text_gap(arrived)
                for caption, final in self._captions.output_text(event.output_text):
                    self._queue_caption(caption, final=final)
                self._text_at = arrived
                self._text_open = self._captions.open_sentence
                self._text_cut = self._input_stopped(arrived)
            elif self._captions.pause():
                # No text = the speaker paused: finish the open sentence.
                self._queue_caption("", final=True)

        if event.turn_complete and self._captions.pause():
            self._queue_caption("", final=True)

    # --- Captions -------------------------------------------------------------------

    def _queue_caption(self, text: str, *, final: bool) -> None:
        """One lk.translation message for the caption task. The frontend filters by
        the attributes; the source language is the one known right now."""
        if not text and not final:
            return
        attributes = {
            "target_lang": self._target_lang,
            "source_identity": self._speaker_identity,
            "final": "true" if final else "false",
        }
        if self._source_language.current:
            attributes["source_lang"] = self._source_language.current
        self._caption_queue.put_nowait((text, attributes))

    async def _pump_captions(self) -> None:
        """Send the queued captions in order, apart from the audio."""
        while True:
            text, attributes = await self._caption_queue.get()
            await self._send_caption(text, attributes)

    async def _flush_captions(self) -> None:
        """Send what is still queued (the session is closing; tests use it too)."""
        while not self._caption_queue.empty():
            text, attributes = self._caption_queue.get_nowait()
            await self._send_caption(text, attributes)

    async def _send_caption(self, text: str, attributes: dict[str, str]) -> None:
        """Best-effort text-stream publish: each caption is its own message."""
        started = time.monotonic()
        try:
            writer = await self._room.local_participant.stream_text(
                topic="lk.translation",
                sender_identity=self._speaker_identity,
                attributes=attributes,
            )
            if text:
                await writer.write(text)
            await writer.aclose()
            self.stats.captions_sent += 1
        except Exception as exc:
            logger.debug("text-stream publish failed: %s", exc)
        took = time.monotonic() - started
        if took >= SLOW_SEND_SEC:
            self.stats.slow_caption_sends += 1
            self._warn(
                "slow_caption_send",
                "sending a caption took %.1fs",
                took,
                sec=round(took, 2),
            )
