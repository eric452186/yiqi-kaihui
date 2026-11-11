"""LiveKit Agents entrypoint: dispatches the translation router into each room."""

from __future__ import annotations

import logging

from dotenv import load_dotenv
from livekit.agents import (
    AgentServer,
    AutoSubscribe,
    JobContext,
    cli,
)

from config import TRANSLATOR_MARKER_ATTR, gemini_api_key, gemini_model
from gemini_link import register_secret
from metrics import MetricsSink
from router import TranslationRouter

logger = logging.getLogger("translator.agent")

load_dotenv(".env.local")


server = AgentServer()


# Dispatch name. Must match TRANSLATOR_AGENT_NAME in src/lib/config.ts.
# We use a unique name (not "translator") so we don't collide with stale Cloud
# Agents registered under common names — see git history for the diagnosis.
@server.rtc_session(agent_name="gemini-translator")
async def translator_entrypoint(ctx: JobContext) -> None:
    """One worker process per room. Subscribes to all human mic tracks and
    publishes translator tracks based on per-participant `lang` attributes."""
    ctx.log_context_fields = {"room": ctx.room.name}

    # A missing key no longer keeps the agent out of the room (stage 5): sessions
    # fail with an "auth" error, listeners hear the original voice and see
    # 「無法翻譯」, and translation starts once the key is set (polled).
    api_key = gemini_api_key()
    register_secret(api_key)
    if not api_key:
        logger.error(
            "GEMINI_API_KEY is not set: listeners hear the original voice until it is "
            "set in translator/.env.local (or the agent's secrets)"
        )

    await ctx.connect(auto_subscribe=AutoSubscribe.AUDIO_ONLY)

    # Surface a basic agent state so frontends can show "translator ready", and
    # mark this participant as our translator (duplicate check in router.py).
    try:
        await ctx.room.local_participant.set_attributes(
            {"lk.agent.state": "listening", TRANSLATOR_MARKER_ATTR: "1"}
        )
    except Exception as exc:
        logger.debug("set agent state attr failed: %s", exc)

    router = TranslationRouter(
        ctx.room,
        on_duplicate=lambda: ctx.shutdown(
            reason="another translator agent is in this room"
        ),
        metrics=MetricsSink.from_env(),
    )
    router.start()

    async def _shutdown() -> None:
        router.log_stats()
        await router.aclose()

    ctx.add_shutdown_callback(_shutdown)

    logger.info(
        "translation router ready for room=%s (model=%s)",
        ctx.room.name,
        gemini_model(),
    )


if __name__ == "__main__":
    cli.run_app(server)
