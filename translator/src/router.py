"""Reconciles the set of active GeminiSession instances to room demand."""

from __future__ import annotations

import asyncio
import contextlib
import logging
import time
from collections.abc import Callable

from livekit import rtc

from config import (
    CONFIG_POLL_SEC,
    LOOP_STALL_CHECK_SEC,
    LOOP_STALL_WARN_SEC,
    NATIVE_LANG,
    PARTICIPANT_LANG_ATTR,
    RECONCILE_DEBOUNCE_SEC,
    SESSION_GRACE_SEC,
    STATS_LOG_INTERVAL_SEC,
    SUPPORTED_LANGS,
    TRANSLATOR_MARKER_ATTR,
    gemini_settings_fingerprint,
)
from metrics import MetricsSink, process_status
from session import GeminiSession
from source_language import SpeakerLanguage

logger = logging.getLogger("translator.router")

# (speaker_identity, target_lang)
SessionKey = tuple[str, str]


def _is_agent(p: rtc.RemoteParticipant) -> bool:
    """Agents (e.g. another translator) are never speakers or listeners: their
    audio is already a translation, and translating it again would loop."""
    return p.kind == rtc.ParticipantKind.PARTICIPANT_KIND_AGENT


def _short(identity: object) -> str:
    """A participant in logs: the first 8 characters of the identity (a random
    UUID). Never the name; and short enough that the console does not cut it."""
    return str(identity or "?")[:8]


class TranslationRouter:
    """Owns the room's translation-session lifecycle.

    Demand model (from grill Q16, adjusted for CLAUDE.md 語言規則):
      A session (S, T) exists iff there is at least one human listener with
      lang == T (T is a supported language, never "none") AND speaker S has an
      enabled mic track AND S.lang != T. A speaker whose lang is "none"
      (原文), unset or unknown is translated into every wanted language — the
      model detects what they actually speak, and with echoTargetLanguage it
      repeats speech that is already in T.

    Mute or last-listener-leaves triggers a SESSION_GRACE_SEC teardown so brief
    coughs/toggles don't thrash Gemini connections.

    Stage 5 additions: a re-subscribed speaker track is handed to the running
    sessions (after a LiveKit reconnect the old track object no longer delivers
    audio); the Gemini key/model in translator/.env.local is polled and changes
    reconnect every session; a second translator agent in the room makes the one
    with the larger identity leave; an "agent status" line is logged regularly.
    People joining and leaving, language choices and microphones going on and off
    are logged too (2026-11-11: without them a hands-on test could not be
    reconstructed from the log).
    """

    def __init__(
        self,
        room: rtc.Room,
        *,
        on_duplicate: Callable[[], None] | None = None,
        metrics: MetricsSink | None = None,
    ) -> None:
        self._room = room
        self._on_duplicate = on_duplicate
        self._metrics = metrics or MetricsSink(None)
        self._yielded = False
        self._lk_reconnects = 0
        self._loop_stalls = 0

        # Per-speaker mic track that is currently subscribed and unmuted.
        self._speaker_tracks: dict[str, rtc.RemoteAudioTrack] = {}

        # Active sessions keyed by (speaker_identity, target_lang).
        self._sessions: dict[SessionKey, GeminiSession] = {}

        # Each speaker's detected language, shared by all of their sessions so every
        # listener sees the same "翻譯自Z" (source_language.py).
        self._speaker_langs: dict[str, SpeakerLanguage] = {}

        # Pending teardown timers keyed the same way.
        self._grace_tasks: dict[SessionKey, asyncio.Task] = {}

        # Sessions whose grace period ran out and that are being closed right now
        # (their teardown must not be cancelled halfway, see _grace_teardown).
        self._closing: set[SessionKey] = set()

        # Detached close tasks (fire-and-forget); we keep references to prevent
        # the GC from collecting them mid-shutdown.
        self._detached_tasks: set[asyncio.Task] = set()

        self._background: list[asyncio.Task] = []
        self._reconcile_handle: asyncio.TimerHandle | None = None
        self._reconcile_lock = asyncio.Lock()

    # --- Lifecycle ---------------------------------------------------------

    def start(self) -> None:
        room = self._room

        @room.on("participant_connected")
        def _on_conn(p: rtc.RemoteParticipant) -> None:
            if not _is_agent(p):
                logger.info(
                    "participant %s joined (lang=%s)",
                    _short(p.identity),
                    (p.attributes or {}).get(PARTICIPANT_LANG_ATTR) or "not set",
                )
            self._check_duplicate_agents()
            self._schedule_reconcile()

        @room.on("participant_disconnected")
        def _on_disc(p: rtc.RemoteParticipant) -> None:
            if not _is_agent(p):
                logger.info("participant %s left", _short(p.identity))
            self._on_participant_left(p.identity)
            self._schedule_reconcile()

        @room.on("participant_attributes_changed")
        def _on_attrs(changed: dict[str, str], p: rtc.Participant) -> None:
            if PARTICIPANT_LANG_ATTR in (changed or {}):
                logger.info(
                    "participant %s chose lang=%s",
                    _short(getattr(p, "identity", None)),
                    changed[PARTICIPANT_LANG_ATTR] or "not set",
                )
            self._check_duplicate_agents()
            self._schedule_reconcile()

        @room.on("track_subscribed")
        def _on_subscribed(
            track: rtc.Track,
            _pub: rtc.RemoteTrackPublication,
            participant: rtc.RemoteParticipant,
        ) -> None:
            if _is_agent(participant):
                return
            if track.kind == rtc.TrackKind.KIND_AUDIO and isinstance(
                track, rtc.RemoteAudioTrack
            ):
                self._set_speaker_track(participant.identity, track)
                self._schedule_reconcile()

        @room.on("track_unsubscribed")
        def _on_unsubscribed(
            track: rtc.Track,
            _pub: rtc.RemoteTrackPublication,
            participant: rtc.RemoteParticipant,
        ) -> None:
            if track.kind == rtc.TrackKind.KIND_AUDIO:
                if self._speaker_tracks.get(participant.identity) is track:
                    self._speaker_tracks.pop(participant.identity, None)
                self._schedule_reconcile()

        @room.on("track_muted")
        def _on_muted(pub: rtc.TrackPublication, p: rtc.Participant) -> None:
            self._log_mic(pub, p, "muted")
            self._schedule_reconcile()

        @room.on("track_unmuted")
        def _on_unmuted(pub: rtc.TrackPublication, p: rtc.Participant) -> None:
            self._log_mic(pub, p, "unmuted")
            self._schedule_reconcile()

        @room.on("reconnecting")
        def _on_reconnecting() -> None:
            self._lk_reconnects += 1
            logger.warning("agent lost its LiveKit connection; reconnecting")
            self._metrics.write("lk_reconnecting", room=self._room_name())

        @room.on("reconnected")
        def _on_reconnected() -> None:
            logger.info("agent reconnected to LiveKit")
            self._metrics.write("lk_reconnected", room=self._room_name())
            self._schedule_reconcile()

        # Backfill any participants/tracks already present at startup.
        for p in room.remote_participants.values():
            if _is_agent(p):
                continue
            for pub in p.track_publications.values():
                if (
                    pub.track
                    and pub.kind == rtc.TrackKind.KIND_AUDIO
                    and isinstance(pub.track, rtc.RemoteAudioTrack)
                ):
                    self._speaker_tracks[p.identity] = pub.track

        self._background = [
            asyncio.create_task(self._watch_config(), name="router/config"),
            asyncio.create_task(self._log_stats_periodically(), name="router/stats"),
            asyncio.create_task(self._watch_loop(), name="router/loop"),
        ]
        self._check_duplicate_agents()
        self._schedule_reconcile()

    async def aclose(self) -> None:
        if self._reconcile_handle:
            self._reconcile_handle.cancel()
            self._reconcile_handle = None

        for task in self._background:
            task.cancel()
        for task in self._background:
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await task
        self._background.clear()

        for task in self._grace_tasks.values():
            task.cancel()
        self._grace_tasks.clear()

        await asyncio.gather(
            *(s.aclose() for s in self._sessions.values()),
            return_exceptions=True,
        )
        self._sessions.clear()

    # --- Speaker tracks ----------------------------------------------------

    @staticmethod
    def _log_mic(pub: rtc.TrackPublication, p: rtc.Participant, what: str) -> None:
        is_audio = getattr(pub, "kind", None) == rtc.TrackKind.KIND_AUDIO
        is_agent = (
            getattr(p, "kind", None) == rtc.ParticipantKind.PARTICIPANT_KIND_AGENT
        )
        if is_audio and not is_agent:
            logger.info("mic of %s %s", _short(getattr(p, "identity", None)), what)

    def _set_speaker_track(self, identity: str, track: rtc.RemoteAudioTrack) -> None:
        """Remember the speaker's current mic track and hand it to their running
        sessions (a re-subscription, e.g. after the agent reconnected to LiveKit,
        gives a new track object; the old one stops delivering audio)."""
        self._speaker_tracks[identity] = track
        for (speaker, _lang), session in self._sessions.items():
            if speaker == identity and session.speaker_track is not track:
                session.update_track(track)

    # --- Reconciliation ----------------------------------------------------

    def _schedule_reconcile(self) -> None:
        loop = asyncio.get_event_loop()
        if self._reconcile_handle is not None:
            self._reconcile_handle.cancel()
        self._reconcile_handle = loop.call_later(
            RECONCILE_DEBOUNCE_SEC,
            lambda: asyncio.create_task(self._reconcile()),
        )

    async def _reconcile(self) -> None:
        async with self._reconcile_lock:
            # A speaker may have chosen another language (or 原文): the language
            # shown to listeners follows it (source_language.py).
            for identity, source in self._speaker_langs.items():
                self._sync_own_language(identity, source)

            desired = self._compute_desired_sessions()
            existing = set(self._sessions.keys())

            # Cancel any pending grace teardowns for sessions we still want (not the
            # ones that are already closing: see _grace_teardown).
            for key in (desired & set(self._grace_tasks.keys())) - self._closing:
                task = self._grace_tasks.pop(key)
                task.cancel()

            # Schedule grace teardown for sessions no longer desired.
            for key in existing - desired:
                if key not in self._grace_tasks:
                    self._grace_tasks[key] = asyncio.create_task(
                        self._grace_teardown(key)
                    )

            # Start newly-desired sessions.
            for key in desired - existing:
                if key in self._closing:
                    # The old session for this key is closing right now: let it
                    # finish before starting a new one (_grace_teardown reconciles
                    # again when it is done).
                    continue
                speaker_identity, target_lang = key
                track = self._speaker_tracks.get(speaker_identity)
                if track is None:
                    continue
                session = GeminiSession(
                    room=self._room,
                    speaker_identity=speaker_identity,
                    speaker_track=track,
                    target_lang=target_lang,
                    metrics=self._metrics,
                    source_language=self._speaker_language(speaker_identity),
                )
                self._sessions[key] = session
                try:
                    await session.start()
                except Exception as exc:
                    logger.exception(
                        "failed to start session %s -> %s: %s",
                        speaker_identity,
                        target_lang,
                        exc,
                    )
                    self._sessions.pop(key, None)

            # A session whose speaker got a new track while it was being created.
            for (speaker, _lang), session in self._sessions.items():
                track = self._speaker_tracks.get(speaker)
                if track is not None and session.speaker_track is not track:
                    session.update_track(track)

    def _compute_desired_sessions(self) -> set[SessionKey]:
        target_langs = self._listener_target_langs()
        if not target_langs:
            return set()

        speakers = self._active_speakers()

        desired: set[SessionKey] = set()
        for speaker_identity, source_lang in speakers:
            for tgt in target_langs:
                if tgt == source_lang:
                    continue
                desired.add((speaker_identity, tgt))
        return desired

    def _listener_target_langs(self) -> set[str]:
        """Supported languages any human listener wants ("none" and unknown
        values are ignored, so a bad attribute can't open Gemini sessions)."""
        langs: set[str] = set()
        for p in self._room.remote_participants.values():
            if _is_agent(p):
                continue
            lang = (p.attributes or {}).get(PARTICIPANT_LANG_ATTR)
            if lang in SUPPORTED_LANGS:
                langs.add(lang)
        return langs

    def _active_speakers(self) -> list[tuple[str, str]]:
        """List of (identity, lang) for humans that have an enabled mic track.

        lang is the speaker's supported language, or NATIVE_LANG when they
        chose "none" (原文) or the attribute is unset/unknown (CLAUDE.md: the
        default is "none"); such speakers are translated into every target."""
        out: list[tuple[str, str]] = []
        for p in self._room.remote_participants.values():
            if _is_agent(p):
                continue
            if p.identity not in self._speaker_tracks:
                continue
            if not self._has_unmuted_mic(p):
                continue
            lang = (p.attributes or {}).get(PARTICIPANT_LANG_ATTR)
            out.append((p.identity, lang if lang in SUPPORTED_LANGS else NATIVE_LANG))
        return out

    def _speaker_language(self, identity: str) -> SpeakerLanguage:
        """The speaker's language as listeners see it, shared by all of the
        speaker's sessions: their own chosen language, or (on 原文) what Gemini
        detects (source_language.py)."""
        source = self._speaker_langs.get(identity)
        if source is None:
            source = self._speaker_langs[identity] = SpeakerLanguage()
            self._sync_own_language(identity, source)
        return source

    def _sync_own_language(self, identity: str, source: SpeakerLanguage) -> None:
        own: str | None = None
        for p in self._room.remote_participants.values():
            if p.identity == identity:
                lang = (p.attributes or {}).get(PARTICIPANT_LANG_ATTR)
                own = lang if lang in SUPPORTED_LANGS else None
                break
        if source.set_own_language(own):
            logger.info(
                "source language of %s is now %s (the speaker chose %s)",
                _short(identity),
                source.current or "unknown",
                own or "no language",
            )

    def _has_unmuted_mic(self, p: rtc.RemoteParticipant) -> bool:
        for pub in p.track_publications.values():
            if pub.kind == rtc.TrackKind.KIND_AUDIO and not pub.muted:
                return True
        return False

    # --- Teardown ----------------------------------------------------------

    async def _grace_teardown(self, key: SessionKey) -> None:
        try:
            await asyncio.sleep(SESSION_GRACE_SEC)
        except asyncio.CancelledError:
            return

        # If, after the grace window, the session is still undesired, kill it.
        closed = False
        if key in self._sessions and key not in self._compute_desired_sessions():
            session = self._sessions.pop(key)
            # Closing takes a moment (Gemini connections, unpublishing the track).
            # A reconcile that wants this key again meanwhile (the speaker unmuted
            # just now) used to cancel this task halfway through aclose(), leaving
            # the old track published and its Gemini connection open, and started a
            # second session with the same track name next to it. While the key is
            # in _closing the reconcile leaves both alone.
            self._closing.add(key)
            try:
                await session.aclose()
            finally:
                self._closing.discard(key)
            closed = True
        self._grace_tasks.pop(key, None)
        if closed:
            # Look once more: a reconcile that ran meanwhile skipped this key.
            self._schedule_reconcile()

    async def _grace_tasks_done(self) -> None:
        """Wait for the pending grace teardowns (tests)."""
        await asyncio.gather(*list(self._grace_tasks.values()), return_exceptions=True)

    def _on_participant_left(self, identity: str) -> None:
        """Speaker fully left: immediate teardown of all their sessions."""
        self._speaker_tracks.pop(identity, None)
        self._speaker_langs.pop(identity, None)
        for key in list(self._sessions.keys()):
            if key[0] == identity:
                session = self._sessions.pop(key)
                # Cancel any pending grace teardown so we don't double-close.
                pending = self._grace_tasks.pop(key, None)
                if pending:
                    pending.cancel()
                task = asyncio.create_task(session.aclose())
                self._detached_tasks.add(task)
                task.add_done_callback(self._detached_tasks.discard)

    # --- Duplicate translators -----------------------------------------------

    def _check_duplicate_agents(self) -> None:
        """Two translator agents in one room (e.g. two re-dispatch requests at the
        same moment) would publish the same tx tracks twice: the one with the
        larger identity leaves. The frontend listens to the smaller one too."""
        if self._yielded or self._on_duplicate is None:
            return
        me = getattr(self._room.local_participant, "identity", None)
        if not isinstance(me, str) or not me:
            return
        for p in self._room.remote_participants.values():
            if not _is_agent(p) or not isinstance(p.identity, str):
                continue
            if (p.attributes or {}).get(TRANSLATOR_MARKER_ATTR) != "1":
                continue
            if p.identity < me:
                self._yielded = True
                logger.warning(
                    "another translator agent (%s) is in room %s; leaving so listeners hear one translation",
                    p.identity,
                    self._room_name(),
                )
                self._on_duplicate()
                return

    # --- Settings and statistics ---------------------------------------------

    def _room_name(self) -> str:
        return str(getattr(self._room, "name", "") or "")

    async def _watch_config(self) -> None:
        """Re-read the Gemini key/model (translator/.env.local) and reconnect every
        session when they change, so a fixed or broken key takes effect at once."""
        last = gemini_settings_fingerprint()
        while True:
            await asyncio.sleep(CONFIG_POLL_SEC)
            current = gemini_settings_fingerprint()
            if current == last:
                continue
            last = current
            logger.info(
                "Gemini key or model changed; reconnecting %d translation(s) in room %s",
                len(self._sessions),
                self._room_name(),
            )
            self._metrics.write("config_changed", room=self._room_name())
            for session in self._sessions.values():
                session.config_changed()

    async def _watch_loop(self) -> None:
        """Log when the agent itself stood still (LOOP_STALL_WARN_SEC in config.py):
        every translation in the room pauses meanwhile."""
        while True:
            started = time.monotonic()
            await asyncio.sleep(LOOP_STALL_CHECK_SEC)
            stalled = time.monotonic() - started - LOOP_STALL_CHECK_SEC
            if stalled >= LOOP_STALL_WARN_SEC:
                self._loop_stalls += 1
                logger.warning(
                    "the agent stood still for %.1fs (no CPU time or a blocked event "
                    "loop); translations in room %s paused meanwhile",
                    stalled,
                    self._room_name(),
                )
                self._metrics.write(
                    "loop_stall", room=self._room_name(), sec=round(stalled, 2)
                )

    async def _log_stats_periodically(self) -> None:
        while True:
            await asyncio.sleep(STATS_LOG_INTERVAL_SEC)
            self.log_stats()

    def log_stats(self) -> None:
        status = process_status()
        sessions = [
            {
                "speaker": speaker,
                "target": lang,
                "state": session.state,
                "published": session.published,
                **session.stats.summary(),
            }
            for (speaker, lang), session in self._sessions.items()
        ]
        logger.info(
            "agent status room=%s sessions=%d lk_reconnects=%d rss_mb=%s parent_rss_mb=%s "
            "tasks=%s stalls=%d",
            self._room_name(),
            len(sessions),
            self._lk_reconnects,
            status.get("rss_mb"),
            status.get("parent_rss_mb"),
            status.get("tasks"),
            self._loop_stalls,
        )
        for s in sessions:
            logger.info(
                "  %s -> %s: state=%s published=%s links=%s go_aways=%s drops=%s fatal=%s "
                "latency_p50=%s tokens=%s/%s pauses=%s lag=%s",
                _short(s["speaker"]),
                s["target"],
                s["state"],
                s["published"],
                s["links"],
                s["go_aways"],
                s["drops"],
                s["fatal"],
                s["latency_p50"],
                s.get("tokens_in"),
                s.get("tokens_out"),
                s.get("mid_sentence_pauses"),
                s.get("max_output_lag"),
            )
        self._metrics.write(
            "status",
            room=self._room_name(),
            lk_reconnects=self._lk_reconnects,
            loop_stalls=self._loop_stalls,
            **status,
            sessions=sessions,
        )
