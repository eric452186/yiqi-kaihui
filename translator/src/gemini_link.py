"""One WebSocket connection to Gemini Live Translate, plus the pure helpers around it.

We talk to Gemini Live via a raw WebSocket against the v1beta BidiGenerateContent
endpoint (as the upstream example does) rather than google-genai's SDK, so we control
the exact JSON. A translation session (session.py) may use several connections in a
row: the server resets each connection about every 10 minutes (it sends `goAway`
first) and a session is resumed on the next connection with the latest
`sessionResumptionUpdate.newHandle` (Live API session management guide).

Facts measured on 2026-11-11 (CLAUDE.md 已確認的細節, stage 5):
- the key works in the `x-goog-api-key` header, so it is never part of the URL;
- a wrong key opens the WebSocket and then closes it with 1007 "API key not valid";
- resuming with an unknown handle closes with 1008 "BidiGenerateContent session not
  found" (start a fresh session instead);
- `sessionResumption` and `contextWindowCompression` are accepted by Live Translate;
- the server sends something about every 0.2 s even during silence.
"""

from __future__ import annotations

import asyncio
import base64
import contextlib
import json
import re
import time
from collections.abc import AsyncIterator, Awaitable, Callable
from dataclasses import dataclass, field
from typing import Any

import websockets
from websockets.exceptions import ConnectionClosed, InvalidStatus

from config import (
    ECHO_TARGET_LANGUAGE,
    GEMINI_CONTEXT_COMPRESSION,
    GEMINI_INPUT_SAMPLE_RATE,
    GEMINI_PING_INTERVAL_SEC,
    GEMINI_PING_TIMEOUT_SEC,
    GEMINI_SETUP_TIMEOUT_SEC,
)

GEMINI_WS_URL = (
    "wss://generativelanguage.googleapis.com/ws/"
    "google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent"
)

AUDIO_MIME = f"audio/pcm;rate={GEMINI_INPUT_SAMPLE_RATE}"


# --- Errors -------------------------------------------------------------------


# Plain-language reasons used in logs and metrics.
ERROR_REASONS = {
    "auth": "the Gemini API key is missing or not valid",
    "permission": "the Gemini API key has no permission (blocked, leaked or project issue)",
    "quota": "Gemini quota exhausted (429 / RESOURCE_EXHAUSTED)",
    "model": "the Gemini model does not exist or does not support this",
    "invalid_setup": "Gemini rejected the session setup",
    "policy": "Gemini refused the session",
    "session_not_found": "the session to resume no longer exists",
    "network": "network error",
    "server": "Gemini server error",
    "timeout": "Gemini did not answer in time",
    "closed": "Gemini closed the connection",
}

# Errors that retrying soon cannot fix: the session stops (its track is unpublished
# so listeners hear the original voice) and is retried after FATAL_RETRY_SEC or when
# the key/model changes.
FATAL_KINDS = frozenset(
    {"auth", "permission", "quota", "model", "invalid_setup", "policy"}
)


class GeminiError(Exception):
    """A Gemini connection failed or ended. `kind` is a key of ERROR_REASONS."""

    def __init__(self, kind: str, detail: str = "", *, code: int | None = None) -> None:
        self.kind = kind
        self.detail = redact(detail)
        self.code = code
        super().__init__(f"{kind}: {self.detail}" if self.detail else kind)

    @property
    def fatal(self) -> bool:
        return self.kind in FATAL_KINDS

    @property
    def reason(self) -> str:
        return ERROR_REASONS.get(self.kind, self.kind)


_SECRETS: set[str] = set()


def register_secret(value: str) -> None:
    """Remember a secret (the API key) so redact() removes it from any text."""
    if value and len(value) >= 8:
        _SECRETS.add(value)


_KEY_IN_URL = re.compile(r"(key=)[^&\s\"']+", re.IGNORECASE)
_KEY_HEADER = re.compile(
    r"(x-goog-api-key['\"]?\s*[:=]\s*['\"]?)[^\s'\",}]+", re.IGNORECASE
)


def redact(text: object) -> str:
    """Remove API keys from text before it is logged (CLAUDE.md 工作規則 4)."""
    s = str(text or "")
    for secret in _SECRETS:
        s = s.replace(secret, "***")
    s = _KEY_IN_URL.sub(r"\1***", s)
    return _KEY_HEADER.sub(r"\1***", s)


def _has(text: str, *words: str) -> bool:
    lower = text.lower()
    return any(word in lower for word in words)


def classify_close(code: int | None, reason: str) -> GeminiError:
    """Turn a WebSocket close (code, reason) from Gemini into a GeminiError."""
    reason = reason or ""
    if _has(reason, "goaway"):
        # Measured: 50 s after goAway the server aborts a connection the client kept
        # open: 1008 "Connection aborted because the client failed to close the
        # connection after receiving a GoAway signal ...". Resume, don't stop.
        return GeminiError("closed", reason, code=code)
    if _has(reason, "inactivity"):
        # Measured: a connection that gets no audio for 120 s is closed with 1008
        # "Session closed due to client inactivity." Reconnect, don't stop.
        return GeminiError("closed", reason, code=code)
    if _has(reason, "quota", "exhausted", "rate limit", "too many requests"):
        return GeminiError("quota", reason, code=code)
    if _has(reason, "api key", "api_key", "unauthenticated", "credential"):
        return GeminiError("auth", reason, code=code)
    if _has(reason, "permission", "leaked", "forbidden", "billing", "verification"):
        return GeminiError("permission", reason, code=code)
    if _has(reason, "session not found"):
        return GeminiError("session_not_found", reason, code=code)
    if code == 1007:
        # Invalid argument, e.g. "Unknown name ... at 'setup.generation_config'".
        if _has(reason, "model"):
            return GeminiError("model", reason, code=code)
        return GeminiError("invalid_setup", reason, code=code)
    if code == 1008:
        if _has(reason, "model", "not found", "not supported"):
            return GeminiError("model", reason, code=code)
        return GeminiError("policy", reason, code=code)
    if code in (None, 1006):
        return GeminiError("network", reason or "connection lost", code=code)
    if code in (1011, 1012, 1013, 1014):
        return GeminiError("server", reason, code=code)
    return GeminiError("closed", reason, code=code)


def classify_handshake(status: int, body: str = "") -> GeminiError:
    """The WebSocket upgrade itself was refused with an HTTP status."""
    detail = f"HTTP {status} {body[:200]}".strip()
    if status == 429:
        return GeminiError("quota", detail, code=status)
    if status in (401,):
        return GeminiError("auth", detail, code=status)
    if status == 403:
        return GeminiError(
            "auth" if _has(body, "api key") else "permission", detail, code=status
        )
    if status == 404:
        return GeminiError("model", detail, code=status)
    if 400 <= status < 500:
        return GeminiError("invalid_setup", detail, code=status)
    return GeminiError("server", detail, code=status)


def classify_exception(exc: BaseException) -> GeminiError:
    """Any exception from connecting / sending / receiving -> GeminiError."""
    if isinstance(exc, GeminiError):
        return exc
    if isinstance(exc, InvalidStatus):
        body = (exc.response.body or b"").decode("utf-8", "replace")
        return classify_handshake(exc.response.status_code, body)
    if isinstance(exc, ConnectionClosed):
        rcvd = exc.rcvd
        return classify_close(rcvd.code if rcvd else None, rcvd.reason if rcvd else "")
    if isinstance(exc, (asyncio.TimeoutError, TimeoutError)):
        return GeminiError("timeout", str(exc))
    if isinstance(exc, OSError):
        return GeminiError("network", f"{type(exc).__name__}: {exc}")
    return GeminiError("network", f"{type(exc).__name__}: {exc}")


# --- Setup and server messages --------------------------------------------------


def build_setup_payload(
    target_lang: str,
    *,
    model: str,
    handle: str | None = None,
    compression: dict | None = None,
) -> dict:
    """The first message on a connection (v1beta BidiGenerateContentSetup).

    - `translationConfig` sits in `generationConfig`; `echoTargetLanguage` is on
      (config.py).
    - Both transcription configs sit at the top of `setup` (Live API reference):
      the Live Translate guide nests them in `generationConfig`, but this endpoint
      rejects that with 1007 (tested 2026-11-10). `inputAudioTranscription` gives
      the detected source language (captions' `source_lang`, stage 4).
    - `sessionResumption` makes the server send resumption handles; `handle`
      resumes an earlier session (stage 5).
    - `contextWindowCompression` lets a session run longer than 15 minutes.
    """
    setup: dict[str, Any] = {
        "model": f"models/{model}",
        "inputAudioTranscription": {},
        "outputAudioTranscription": {},
        "generationConfig": {
            "responseModalities": ["AUDIO"],
            "translationConfig": {
                "targetLanguageCode": target_lang,
                "echoTargetLanguage": ECHO_TARGET_LANGUAGE,
            },
        },
        "realtimeInputConfig": {
            "automaticActivityDetection": {"disabled": False},
        },
        "sessionResumption": {"handle": handle} if handle else {},
    }
    if compression is None:
        compression = GEMINI_CONTEXT_COMPRESSION
    if compression:
        setup["contextWindowCompression"] = compression
    return {"setup": setup}


def parse_duration(value: Any) -> float | None:
    """A protobuf Duration as JSON ("12.5s") or {"seconds": .., "nanos": ..}."""
    if value is None:
        return None
    if isinstance(value, (int, float)):
        return float(value)
    if isinstance(value, str):
        text = value.strip().rstrip("s")
        try:
            return float(text)
        except ValueError:
            return None
    if isinstance(value, dict):
        try:
            return float(value.get("seconds", 0)) + float(value.get("nanos", 0)) / 1e9
        except (TypeError, ValueError):
            return None
    return None


@dataclass
class ServerEvent:
    """What one server message means for a translation session."""

    setup_complete: bool = False
    audio: list[bytes] = field(default_factory=list)
    input_language: str | None = None
    # outputTranscription: None = absent; "" = present without text (the speaker
    # paused); otherwise the translated text piece.
    output_text: str | None = None
    turn_complete: bool = False
    go_away_sec: float | None = None
    resumption_handle: str | None = None
    # usageMetadata: the tokens this message accounts for (not running totals;
    # measured: 25 + 25 per second of audio sent, none while nothing is sent).
    tokens_in: int = 0
    tokens_out: int = 0
    # When the message arrived (time.monotonic(); 0.0 = not recorded). The output
    # pump handles events later, in order: diagnostics compare the two.
    received_at: float = 0.0


def _count(value: object) -> int:
    try:
        return max(0, int(value or 0))
    except (TypeError, ValueError):
        return 0


def parse_server_message(msg: dict) -> ServerEvent:
    event = ServerEvent()
    if msg.get("setupComplete") is not None:
        event.setup_complete = True

    usage = msg.get("usageMetadata")
    if isinstance(usage, dict):
        event.tokens_in = _count(usage.get("promptTokenCount"))
        event.tokens_out = _count(usage.get("responseTokenCount"))

    update = msg.get("sessionResumptionUpdate")
    if isinstance(update, dict) and update.get("resumable") and update.get("newHandle"):
        event.resumption_handle = str(update["newHandle"])

    go_away = msg.get("goAway")
    if go_away is not None:
        left = (
            parse_duration(go_away.get("timeLeft"))
            if isinstance(go_away, dict)
            else None
        )
        event.go_away_sec = left if left is not None else 0.0

    sc = msg.get("serverContent")
    if isinstance(sc, dict):
        model_turn = sc.get("modelTurn")
        if isinstance(model_turn, dict):
            for part in model_turn.get("parts", []) or []:
                inline = part.get("inlineData") if isinstance(part, dict) else None
                if inline and inline.get("data"):
                    event.audio.append(base64.b64decode(inline["data"]))
        it = sc.get("inputTranscription")
        if isinstance(it, dict):
            event.input_language = (it.get("languageCode") or "").strip() or None
        ot = sc.get("outputTranscription")
        if isinstance(ot, dict):
            event.output_text = ot.get("text") or ""
        if sc.get("turnComplete"):
            event.turn_complete = True
    return event


# --- The connection -------------------------------------------------------------


Connect = Callable[..., Awaitable[Any]]


class GeminiLink:
    """One open, set-up WebSocket connection to Gemini Live."""

    def __init__(self, ws: Any, label: str) -> None:
        self._ws = ws
        self.label = label
        self.last_message_at = time.monotonic()
        self.opened_at = self.last_message_at

    @classmethod
    async def open(
        cls,
        *,
        api_key: str,
        setup: dict,
        label: str,
        connect: Connect | None = None,
        setup_timeout: float = GEMINI_SETUP_TIMEOUT_SEC,
    ) -> GeminiLink:
        """Connect, send `setup` and wait for setupComplete. Raises GeminiError."""
        if not api_key:
            raise GeminiError("auth", "GEMINI_API_KEY is not set")
        register_secret(api_key)
        connect = connect or websockets.connect
        try:
            ws = await asyncio.wait_for(
                connect(
                    GEMINI_WS_URL,
                    # The key goes in a header, never in the URL (stage 5).
                    additional_headers={"x-goog-api-key": api_key},
                    # Enough for ~1 s of 24 kHz 16-bit PCM in base64, with room.
                    max_size=2**22,
                    ping_interval=GEMINI_PING_INTERVAL_SEC,
                    ping_timeout=GEMINI_PING_TIMEOUT_SEC,
                ),
                timeout=setup_timeout,
            )
        except Exception as exc:
            raise classify_exception(exc) from None
        link = cls(ws, label)
        try:
            await ws.send(json.dumps(setup))
            await asyncio.wait_for(link._wait_setup_complete(), timeout=setup_timeout)
        except Exception as exc:
            await link.close()
            raise classify_exception(exc) from None
        return link

    async def _wait_setup_complete(self) -> None:
        while True:
            raw = await self._ws.recv()
            self.last_message_at = time.monotonic()
            try:
                msg = json.loads(raw)
            except (TypeError, ValueError):
                continue
            if msg.get("setupComplete") is not None:
                return

    async def send_audio(self, pcm: bytes) -> None:
        await self._ws.send(
            json.dumps(
                {
                    "realtimeInput": {
                        "audio": {
                            "mimeType": AUDIO_MIME,
                            "data": base64.b64encode(pcm).decode("ascii"),
                        }
                    }
                }
            )
        )

    async def end_audio_stream(self) -> None:
        """No more audio on this connection: Gemini finishes translating what it
        already heard (measured: output continues for a few seconds)."""
        await self._ws.send(json.dumps({"realtimeInput": {"audioStreamEnd": True}}))

    async def events(self) -> AsyncIterator[ServerEvent]:
        """Server messages until the connection ends; an abnormal end raises
        GeminiError (a normal close just stops the iteration)."""
        try:
            async for raw in self._ws:
                self.last_message_at = time.monotonic()
                try:
                    msg = json.loads(raw)
                except (TypeError, ValueError):
                    continue
                if isinstance(msg, dict):
                    event = parse_server_message(msg)
                    event.received_at = self.last_message_at
                    yield event
        except ConnectionClosed as exc:
            err = classify_exception(exc)
            if err.kind == "closed" and err.code in (1000, 1001):
                return
            raise err from None

    async def close(self) -> None:
        with contextlib.suppress(Exception):
            await self._ws.close()
