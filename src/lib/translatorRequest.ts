import { isValidMeetingCode } from "./meetingCode";

/**
 * POST /api/translator（叫回翻譯 Agent）的輸入檢查：JSON `{ room }`，
 * 加上 `Authorization: Bearer <這個人的 LiveKit token>`（伺服器驗簽章、房間相符、本人在房間）。
 */

export type TranslatorRequestResult = { ok: true; room: string } | { ok: false; error: string };

export function parseTranslatorRequest(body: unknown): TranslatorRequestResult {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { ok: false, error: "Request body must be a JSON object" };
  }
  const { room } = body as Record<string, unknown>;
  if (typeof room !== "string" || !isValidMeetingCode(room)) {
    return { ok: false, error: "Invalid meeting code" };
  }
  return { ok: true, room };
}

/** 從 Authorization 標頭取出 Bearer token；格式不對時是 null。 */
export function bearerToken(header: string | null): string | null {
  if (!header) return null;
  const match = /^Bearer\s+([A-Za-z0-9._-]+)$/.exec(header.trim());
  return match ? match[1] : null;
}

/**
 * LiveKit 的派送建立時間（AgentDispatchState.createdAt，int64）轉成毫秒：
 * 依數字大小判斷單位（奈秒、微秒、毫秒或秒），0 或沒有時是 null。
 */
export function dispatchCreatedAtMs(createdAt: bigint | number | undefined | null): number | null {
  if (createdAt === undefined || createdAt === null) return null;
  const value = Number(createdAt);
  if (!Number.isFinite(value) || value <= 0) return null;
  if (value > 1e17) return value / 1e6;
  if (value > 1e14) return value / 1e3;
  if (value > 1e11) return value;
  return value * 1e3;
}
