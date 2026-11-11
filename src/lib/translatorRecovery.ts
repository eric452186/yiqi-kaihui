/**
 * 翻譯 Agent 意外離開會議時自動叫回（階段 5，CLAUDE.md「語言規則」補充規則）：
 * 網站發現 Agent 不在房間一段時間，就請伺服器（POST /api/translator）重新派送。
 * 會議剛開始時 Agent 要 2–5 秒才進房，所以「從沒看過 Agent」時等久一點。
 * 伺服器會再檢查一次（Agent 已在、或 30 秒內派過就不派），多人同時請求也只會派一個。
 */

/** Agent 曾經在房間、現在不見了：等這麼久再叫回。 */
export const AGENT_MISSING_MS = 10_000;
/** 進會議後一直沒看到 Agent：等這麼久再叫回。 */
export const AGENT_NEVER_SEEN_MS = 20_000;
/** 叫回之後 Agent 還沒出現：隔這麼久再請求一次。 */
export const RECOVERY_RETRY_MS = 30_000;
/** 每個人隨機多等 0–3 秒，避免整場會議的人同時請求。 */
export const RECOVERY_JITTER_MS = 3_000;

export interface TranslatorRecoveryState {
  /** 和 LiveKit 的連線正常（重新連線中不請求）。 */
  connected: boolean;
  agentPresent: boolean;
  /** 這次進會議後看過 Agent 嗎。 */
  agentSeen: boolean;
  /** Agent 從什麼時候開始不在（毫秒；Agent 在時是 null）。 */
  missingSince: number | null;
  /** 上次請求叫回的時間（毫秒）；沒請求過是 null。 */
  lastRequestAt: number | null;
  now: number;
  /** 這個人的隨機延遲（0–RECOVERY_JITTER_MS）。 */
  jitterMs?: number;
}

/** 什麼時候該請求叫回 Agent（毫秒時間點）；不需要時是 null。 */
export function translatorRecoveryDueAt(state: TranslatorRecoveryState): number | null {
  if (!state.connected || state.agentPresent || state.missingSince === null) return null;
  const wait = state.agentSeen ? AGENT_MISSING_MS : AGENT_NEVER_SEEN_MS;
  let due = state.missingSince + wait + (state.jitterMs ?? 0);
  if (state.lastRequestAt !== null) due = Math.max(due, state.lastRequestAt + RECOVERY_RETRY_MS);
  return due;
}
