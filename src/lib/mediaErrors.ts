/**
 * 鏡頭／麥克風無法使用的原因（瀏覽器 getUserMedia 的錯誤）與會議連線失敗的原因，
 * 轉成畫面要顯示哪一種中文說明。對照 livekit-client 的 MediaDeviceFailure 與 ConnectionError。
 */

/** denied：沒有權限（使用者封鎖或關掉詢問視窗）；notFound：找不到裝置；inUse：被其他程式占用。 */
export type MediaProblem = "denied" | "notFound" | "inUse" | "other";

export type MediaKind = "audio" | "video";

function errorName(error: unknown): string {
  if (typeof error === "object" && error !== null && "name" in error) {
    return String((error as { name: unknown }).name);
  }
  return "";
}

export function classifyMediaError(error: unknown): MediaProblem {
  switch (errorName(error)) {
    case "NotAllowedError":
    case "PermissionDeniedError":
    case "SecurityError":
      return "denied";
    case "NotFoundError":
    case "DevicesNotFoundError":
    case "OverconstrainedError":
      return "notFound";
    case "NotReadableError":
    case "TrackStartError":
      return "inUse";
    default:
      return "other";
  }
}

export interface MediaProblemGroup {
  problem: MediaProblem;
  /** 有這個問題的裝置（同一種問題合併成一段說明，例如「鏡頭和麥克風」都沒有權限）。 */
  kinds: MediaKind[];
}

/** 要顯示的說明：同一種問題合併；鏡頭排在麥克風前面。 */
export function groupMediaProblems(problems: {
  audio: MediaProblem | null;
  video: MediaProblem | null;
}): MediaProblemGroup[] {
  const groups: MediaProblemGroup[] = [];
  for (const kind of ["video", "audio"] as const) {
    const problem = problems[kind];
    if (!problem) continue;
    const existing = groups.find((group) => group.problem === problem);
    if (existing) existing.kinds.push(kind);
    else groups.push({ problem, kinds: [kind] });
  }
  return groups;
}

/** roomFull：超過每場人數上限；network：連不到伺服器；unavailable：其他原因。 */
export type JoinFailure = "roomFull" | "network" | "unavailable";

/** fetch token 失敗時丟出的錯誤（HTTP 狀態碼）；status 0 代表網路不通。 */
export class TokenRequestError extends Error {
  readonly status: number;

  constructor(status: number) {
    super(`Token request failed (${status})`);
    this.name = "TokenRequestError";
    this.status = status;
  }
}

const NETWORK_REASONS = new Set(["ServerUnreachable", "Timeout", "WebSocket"]);

export function classifyJoinError(error: unknown): JoinFailure {
  if (error instanceof TokenRequestError) {
    // 409：token API 查到房間已經有 8 個人（階段 5，LiveKit 的上限實測沒作用）。
    if (error.status === 409) return "roomFull";
    return error.status === 0 ? "network" : "unavailable";
  }
  if (typeof error === "object" && error !== null) {
    const { name, reasonName, message } = error as {
      name?: unknown;
      reasonName?: unknown;
      message?: unknown;
    };
    if (name === "ConnectionError") {
      const text = typeof message === "string" ? message : "";
      if (reasonName === "NotAllowed" && /full|limit|max/i.test(text)) return "roomFull";
      if (typeof reasonName === "string" && NETWORK_REASONS.has(reasonName)) return "network";
    }
    // fetch() 在網路不通時丟 TypeError。
    if (error instanceof TypeError) return "network";
  }
  return "unavailable";
}
