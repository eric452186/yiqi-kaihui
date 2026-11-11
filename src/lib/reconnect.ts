/**
 * 斷線後怎麼重連（階段 5）：
 * - LiveKit 預設重試 10 次、約 1 分鐘就放棄（之後就到離開頁）。改成前幾次照預設
 *   （0、0.3、1.2、2.7、4.8 秒），之後每 5 秒試一次，斷線滿 3 分鐘才放棄。
 * - 「網路看起來連著其實不通」時瀏覽器不會發出 offline 事件，LiveKit 要等約 15 秒才發現；
 *   這裡另外看 WebRTC 連線（RTCIceTransport）是否持續斷線 2 秒，先顯示「正在重新連線」。
 */

/** 斷線滿這麼久就放棄重連（到離開頁，可以按「重新加入」）。 */
export const RECONNECT_GIVE_UP_MS = 3 * 60_000;

/** 前幾次照 LiveKit 預設的間隔，之後固定每 5 秒。 */
const EARLY_DELAYS_MS = [0, 300, 1_200, 2_700, 4_800];
export const RECONNECT_INTERVAL_MS = 5_000;

/**
 * 第 retryCount 次重連前要等多久（毫秒）；null＝放棄。
 * 第 3 次起加上最多 1 秒的隨機時間，避免整場會議的人同時重連（同 LiveKit 預設）。
 */
export function nextReconnectDelay(
  retryCount: number,
  elapsedMs: number,
  random: () => number = Math.random,
): number | null {
  if (elapsedMs >= RECONNECT_GIVE_UP_MS) return null;
  const base = retryCount < EARLY_DELAYS_MS.length ? EARLY_DELAYS_MS[retryCount] : RECONNECT_INTERVAL_MS;
  const jitter = retryCount <= 1 ? 0 : random() * 1_000;
  return Math.min(base + jitter, RECONNECT_GIVE_UP_MS - elapsedMs);
}

/** WebRTC 連線斷線（disconnected／failed）要持續多久才當成網路中斷。 */
export const ICE_DOWN_GRACE_MS = 2_000;

/** 某條 WebRTC 連線（RTCIceTransport.state）是不是斷了；closed 是已經換掉的舊連線，不算。 */
export function isIceDown(state: string): boolean {
  return state === "disconnected" || state === "failed";
}

/**
 * 依目前所有 WebRTC 連線的狀態，算出「從什麼時候開始斷線」：有任何一條斷了就從那時開始算
 * （previous 不是 null 時沿用），全部正常就是 null。
 */
export function iceDownSince(
  states: readonly string[],
  previous: number | null,
  now: number,
): number | null {
  if (!states.some(isIceDown)) return null;
  return previous ?? now;
}

/** 斷線是否已經持續夠久，要顯示「正在重新連線」。 */
export function iceLooksDown(downSince: number | null, now: number): boolean {
  return downSince !== null && now - downSince >= ICE_DOWN_GRACE_MS;
}
