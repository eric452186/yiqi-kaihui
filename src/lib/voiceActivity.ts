/**
 * 說話亮框的補充規則（CLAUDE.md「介面規格」，2026-11-11 與使用者確認）：我正在聽某位講者的
 * AI 譯音時，那條譯音有聲音，他的格子就亮框。
 *
 * LiveKit 伺服器只把「誰在說話」告訴有訂閱那個人任何一條影音的人。聽譯音時不訂閱講者的原聲，
 * 講者又關著鏡頭就完全收不到，格子永遠不亮。所以另外看我實際聽到的那條譯音有沒有聲音
 * （useTranslatedVoiceActivity 每 100 毫秒量一次）。這裡是純函式：音量 → 現在算不算「有聲音」。
 */

/** 音量（時域取樣的峰值，0–1）到這個值算有聲音；Gemini 沒話說時送的是全 0 的靜音。 */
export const VOICE_LEVEL_THRESHOLD = 0.02;

/** 最後一次有聲音之後亮框再維持多久（字與字、句與句之間不閃爍）。 */
export const VOICE_HOLD_MS = 500;

export interface VoiceActivity {
  /** 最後一次音量到門檻的時間（毫秒）；還沒有過是 null。 */
  lastLoudAt: number | null;
  active: boolean;
}

export const NO_VOICE: VoiceActivity = { lastLoudAt: null, active: false };

/** 依這一次量到的音量更新狀態；沒有變化時回傳原本的物件。 */
export function updateVoiceActivity(
  previous: VoiceActivity,
  level: number,
  now: number,
): VoiceActivity {
  const lastLoudAt = level >= VOICE_LEVEL_THRESHOLD ? now : previous.lastLoudAt;
  const active = lastLoudAt !== null && now - lastLoudAt <= VOICE_HOLD_MS;
  if (lastLoudAt === previous.lastLoudAt && active === previous.active) return previous;
  return { lastLoudAt, active };
}

/** 一段時域取樣（-1 到 1）的峰值。 */
export function peakLevel(samples: ArrayLike<number>): number {
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const value = Math.abs(samples[i]);
    if (value > peak) peak = value;
  }
  return peak;
}

/** 兩個集合內容是否相同（亮框的人沒變就不通知畫面）。 */
export function sameSet<T>(a: ReadonlySet<T>, b: ReadonlySet<T>): boolean {
  if (a.size !== b.size) return false;
  for (const value of a) if (!b.has(value)) return false;
  return true;
}
