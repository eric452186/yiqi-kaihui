import { MAX_NAME_LENGTH } from "./config";
import { isValidMeetingCode } from "./meetingCode";

/**
 * token API（POST /api/token）的輸入檢查：房間＝會議代碼、名字＝會前預覽輸入的名字。
 * identity 不由瀏覽器決定，由伺服器產生隨機 UUID（見 src/app/api/token/route.ts）。
 * 錯誤訊息只給開發者看（瀏覽器依 HTTP 狀態顯示中文提示）。
 */

export interface TokenRequest {
  room: string;
  name: string;
}

/** API 請求內容最多幾個位元組（名字 40 字、會議代碼 12 字，2 KB 綽綽有餘）。 */
export const MAX_REQUEST_BYTES = 2048;

export type JsonBodyResult =
  | { ok: true; value: unknown }
  | { ok: false; status: 400 | 413; error: string };

/**
 * 解析 API 的 JSON 請求內容：太大（> MAX_REQUEST_BYTES）回 413，不是 JSON 回 400。
 * contentLength 是 Content-Length 標頭（沒有時 null），可以先擋掉，不用讀完整個內容。
 */
export function parseJsonBody(text: string | null, contentLength: string | null = null): JsonBodyResult {
  const declared = contentLength === null ? 0 : Number(contentLength);
  if (Number.isFinite(declared) && declared > MAX_REQUEST_BYTES) {
    return { ok: false, status: 413, error: "Request body is too large" };
  }
  if (text === null) return { ok: false, status: 400, error: "Request body must be JSON" };
  if (new TextEncoder().encode(text).length > MAX_REQUEST_BYTES) {
    return { ok: false, status: 413, error: "Request body is too large" };
  }
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, status: 400, error: "Request body must be JSON" };
  }
}

export type TokenRequestResult =
  | { ok: true; value: TokenRequest }
  | { ok: false; error: string };

// 控制字元（換行、tab…）不允許出現在名字裡。
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]/;

export function parseTokenRequest(body: unknown): TokenRequestResult {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { ok: false, error: "Request body must be a JSON object" };
  }
  const { room, name } = body as Record<string, unknown>;

  if (typeof room !== "string" || !isValidMeetingCode(room)) {
    return { ok: false, error: "Invalid meeting code" };
  }
  if (typeof name !== "string" || !name.trim()) {
    return { ok: false, error: "Missing name" };
  }

  const trimmed = name.trim();
  if (CONTROL_CHARS.test(trimmed)) {
    return { ok: false, error: "Name contains control characters" };
  }
  if ([...trimmed].length > MAX_NAME_LENGTH) {
    return { ok: false, error: "Name is too long" };
  }
  return { ok: true, value: { room, name: trimmed } };
}
