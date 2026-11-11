"""Gemini connection helpers: error classification (messages measured 2026-11-11),
message parsing, setup payload, key handling."""

from __future__ import annotations

import base64
import json

import pytest
from websockets.exceptions import ConnectionClosedError
from websockets.frames import Close

import gemini_link
from gemini_link import (
    GEMINI_WS_URL,
    GeminiError,
    GeminiLink,
    build_setup_payload,
    classify_close,
    classify_exception,
    classify_handshake,
    parse_duration,
    parse_server_message,
    redact,
    register_secret,
)


@pytest.mark.parametrize(
    "code,reason,kind,fatal",
    [
        # Measured: a wrong key opens the socket, then closes with 1007.
        (1007, "API key not valid. Please pass a valid API key.", "auth", True),
        # Measured: resuming an unknown handle.
        (1008, "BidiGenerateContent session not found", "session_not_found", False),
        # Measured: the connection was kept open 50 s after goAway.
        (
            1008,
            "Connection aborted because the client failed to close the connection after "
            "receiving a GoAway signal once the session duration",
            "closed",
            False,
        ),
        # Measured: no audio for 120 s (a quiet speaker): reconnect, don't stop.
        (1008, "Session closed due to client inactivity.", "closed", False),
        # Measured (the 2026-11-11 long tests): the free-tier quota.
        (
            1011,
            "You exceeded your current quota, please check your plan and billing "
            "details. For more information on this error, head to: h",
            "quota",
            True,
        ),
        (1011, "Resource has been exhausted (e.g. check quota).", "quota", True),
        (1008, "Quota exceeded for quota metric 'Live API requests'", "quota", True),
        (1008, "RESOURCE_EXHAUSTED", "quota", True),
        (1008, "PERMISSION_DENIED: Your API key was reported as leaked.", "auth", True),
        (1008, "The caller does not have permission", "permission", True),
        (
            1007,
            "Unknown name \"inputAudioTranscription\" at 'setup.generation_config'",
            "invalid_setup",
            True,
        ),
        (1008, "models/gemini-x is not found for API version v1beta", "model", True),
        (1008, "Policy violation", "policy", True),
        (1011, "Internal error encountered.", "server", False),
        (1013, "Try again later", "server", False),
        (1006, "", "network", False),
        (None, "", "network", False),
        (1000, "", "closed", False),
    ],
)
def test_classify_close(code, reason, kind, fatal):
    err = classify_close(code, reason)
    assert err.kind == kind
    assert err.fatal is fatal
    assert err.code == code


@pytest.mark.parametrize(
    "status,body,kind",
    [
        (429, "", "quota"),
        (401, "", "auth"),
        (403, "API key not valid", "auth"),
        (403, "billing", "permission"),
        (404, "", "model"),
        (400, "bad request", "invalid_setup"),
        (500, "", "server"),
        (503, "", "server"),
    ],
)
def test_classify_handshake(status, body, kind):
    assert classify_handshake(status, body).kind == kind


def test_classify_exception():
    assert classify_exception(OSError("unreachable")).kind == "network"
    assert classify_exception(TimeoutError()).kind == "timeout"
    closed = ConnectionClosedError(Close(1007, "API key not valid."), None)
    assert classify_exception(closed).kind == "auth"
    err = GeminiError("quota")
    assert classify_exception(err) is err


def test_redact_removes_registered_keys_and_url_keys():
    register_secret("AIzaRegisteredSecretValue123")
    text = (
        "failed wss://x/BidiGenerateContent?key=AIzaUrlKey456&alt=1 "
        "'x-goog-api-key': 'AIzaHeaderKey789' AIzaRegisteredSecretValue123"
    )
    out = redact(text)
    assert "AIzaUrlKey456" not in out
    assert "AIzaHeaderKey789" not in out
    assert "AIzaRegisteredSecretValue123" not in out
    assert "key=***" in out
    # GeminiError details are redacted too.
    assert "AIzaRegisteredSecretValue123" not in str(
        GeminiError("network", "AIzaRegisteredSecretValue123")
    )


@pytest.mark.parametrize(
    "value,expected",
    [
        ("12.5s", 12.5),
        ("50s", 50.0),
        ({"seconds": 3, "nanos": 500_000_000}, 3.5),
        (7, 7.0),
        (None, None),
        ("soon", None),
    ],
)
def test_parse_duration(value, expected):
    assert parse_duration(value) == expected


def test_parse_server_message():
    audio = base64.b64encode(b"\x01\x00\x02\x00").decode()
    event = parse_server_message(
        {
            "serverContent": {
                "modelTurn": {"parts": [{"inlineData": {"data": audio}}]},
                "inputTranscription": {"text": "你好", "languageCode": "zh"},
                "outputTranscription": {"languageCode": "ja"},
                "turnComplete": True,
            }
        }
    )
    assert event.audio == [b"\x01\x00\x02\x00"]
    assert event.input_language == "zh"
    assert event.output_text == ""  # present without text = the speaker paused
    assert event.turn_complete

    assert parse_server_message({"setupComplete": {}}).setup_complete
    assert parse_server_message({"serverContent": {}}).output_text is None
    assert parse_server_message({"goAway": {"timeLeft": "50s"}}).go_away_sec == 50.0
    assert parse_server_message({"goAway": {}}).go_away_sec == 0.0
    handle = parse_server_message(
        {"sessionResumptionUpdate": {"newHandle": "h", "resumable": True}}
    )
    assert handle.resumption_handle == "h"
    not_resumable = parse_server_message(
        {"sessionResumptionUpdate": {"newHandle": "", "resumable": False}}
    )
    assert not_resumable.resumption_handle is None


def test_parse_usage_metadata():
    """Measured shape: tokens for that stretch of audio, not running totals."""
    usage = parse_server_message(
        {
            "usageMetadata": {
                "promptTokenCount": 25,
                "responseTokenCount": 25,
                "totalTokenCount": 50,
                "promptTokensDetails": [{"modality": "AUDIO", "tokenCount": 25}],
            }
        }
    )
    assert (usage.tokens_in, usage.tokens_out) == (25, 25)
    assert parse_server_message({"serverContent": {}}).tokens_in == 0
    odd = parse_server_message({"usageMetadata": {"promptTokenCount": "x"}})
    assert (odd.tokens_in, odd.tokens_out) == (0, 0)


def test_setup_payload_resumption_and_compression():
    fresh = build_setup_payload("ja", model="m")["setup"]
    assert fresh["model"] == "models/m"
    assert fresh["sessionResumption"] == {}
    assert fresh["contextWindowCompression"] == {"slidingWindow": {}}
    resumed = build_setup_payload("ja", model="m", handle="h1")["setup"]
    assert resumed["sessionResumption"] == {"handle": "h1"}


class _FakeWs:
    def __init__(self, replies):
        self._replies = list(replies)
        self.sent: list[str] = []
        self.closed = False

    async def send(self, data):
        self.sent.append(data)

    async def recv(self):
        reply = self._replies.pop(0)
        if isinstance(reply, Exception):
            raise reply
        return json.dumps(reply)

    def __aiter__(self):
        return self

    async def __anext__(self):
        if not self._replies:
            raise StopAsyncIteration
        reply = self._replies.pop(0)
        if isinstance(reply, Exception):
            raise reply
        return json.dumps(reply)

    async def close(self):
        self.closed = True


async def test_open_sends_the_key_in_a_header_never_in_the_url():
    calls = []
    ws = _FakeWs([{"setupComplete": {}}])

    async def connect(url, **kwargs):
        calls.append((url, kwargs))
        return ws

    setup = build_setup_payload("ja", model="m")
    link = await GeminiLink.open(
        api_key="AIzaHeaderOnly", setup=setup, label="t", connect=connect
    )
    url, kwargs = calls[0]
    assert url == GEMINI_WS_URL
    assert "key=" not in url
    assert kwargs["additional_headers"] == {"x-goog-api-key": "AIzaHeaderOnly"}
    assert json.loads(ws.sent[0]) == setup
    assert isinstance(link, GeminiLink)


async def test_open_with_a_wrong_key_raises_auth():
    ws = _FakeWs(
        [
            ConnectionClosedError(
                Close(1007, "API key not valid. Please pass a valid API key."), None
            )
        ]
    )

    async def connect(url, **kwargs):
        return ws

    with pytest.raises(GeminiError) as info:
        await GeminiLink.open(
            api_key="wrong-key-123", setup={}, label="t", connect=connect
        )
    assert info.value.kind == "auth"
    assert info.value.fatal
    assert ws.closed


async def test_open_without_a_key_does_not_connect():
    async def connect(url, **kwargs):  # pragma: no cover - must not be called
        raise AssertionError("connected without a key")

    with pytest.raises(GeminiError) as info:
        await GeminiLink.open(api_key="", setup={}, label="t", connect=connect)
    assert info.value.kind == "auth"


async def test_events_end_quietly_on_normal_close_and_raise_on_drop():
    ok = GeminiLink(
        _FakeWs([{"serverContent": {}}, ConnectionClosedError(Close(1000, ""), None)]),
        "t",
    )
    assert len([e async for e in ok.events()]) == 1

    dropped = GeminiLink(_FakeWs([ConnectionClosedError(None, None)]), "t")
    with pytest.raises(GeminiError) as info:
        async for _ in dropped.events():
            pass
    assert info.value.kind == "network"


def test_fatal_kinds_are_documented():
    for kind in gemini_link.FATAL_KINDS:
        assert kind in gemini_link.ERROR_REASONS
