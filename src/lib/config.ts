/**
 * Shared frontend constants. Mirrors the agent's `translator/src/config.py`
 * where relevant; keep them in sync if you change either.
 */

// Hard cap on participants per room. The token route also embeds this into
// RoomConfiguration.maxParticipants so the server enforces it.
export const MAX_PARTICIPANTS = 8;

// Sentinel meaning "no translation, native passthrough."
export const NATIVE_LANG = "none";

// Participant attribute carrying each participant's chosen language.
export const PARTICIPANT_LANG_ATTR = "lang";

// Dispatch name of the translation agent. Must match agent_name in
// translator/src/agent.py (the token API dispatches it; e2e tests re-dispatch it).
// A unique name (not "translator") avoids colliding with stale Cloud Agents.
export const TRANSLATOR_AGENT_NAME = "gemini-translator";

/** 名字最多幾個字（會前預覽的名字欄位與 token API 共用）。 */
export const MAX_NAME_LENGTH = 40;
