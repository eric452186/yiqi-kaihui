import { describe, expect, it } from "vitest";
import {
  NO_VOICE,
  VOICE_HOLD_MS,
  VOICE_LEVEL_THRESHOLD,
  peakLevel,
  sameSet,
  updateVoiceActivity,
} from "./voiceActivity";

const T0 = 1_000_000;

describe("updateVoiceActivity（正在聽的譯音有沒有聲音）", () => {
  it("音量到門檻就算有聲音", () => {
    const loud = updateVoiceActivity(NO_VOICE, VOICE_LEVEL_THRESHOLD, T0);
    expect(loud).toEqual({ lastLoudAt: T0, active: true });
  });

  it("還沒有過聲音：靜音不算", () => {
    expect(updateVoiceActivity(NO_VOICE, 0, T0)).toBe(NO_VOICE);
    expect(updateVoiceActivity(NO_VOICE, VOICE_LEVEL_THRESHOLD / 2, T0)).toBe(NO_VOICE);
  });

  it("字與字之間的短暫安靜不熄滅，安靜超過維持時間才熄滅", () => {
    const loud = updateVoiceActivity(NO_VOICE, 0.3, T0);
    const shortGap = updateVoiceActivity(loud, 0, T0 + VOICE_HOLD_MS);
    expect(shortGap.active).toBe(true);
    expect(shortGap).toBe(loud); // 沒有變化：同一個物件
    const quiet = updateVoiceActivity(shortGap, 0, T0 + VOICE_HOLD_MS + 1);
    expect(quiet).toEqual({ lastLoudAt: T0, active: false });
    // 一直安靜：不再變化。
    expect(updateVoiceActivity(quiet, 0, T0 + 10_000)).toBe(quiet);
  });

  it("安靜之後又有聲音：重新亮起", () => {
    const quiet = { lastLoudAt: T0, active: false };
    expect(updateVoiceActivity(quiet, 0.5, T0 + 5_000)).toEqual({
      lastLoudAt: T0 + 5_000,
      active: true,
    });
  });
});

describe("peakLevel", () => {
  it("取絕對值最大的取樣", () => {
    expect(peakLevel(new Float32Array([0, 0.1, -0.5, 0.25]))).toBeCloseTo(0.5);
    expect(peakLevel(new Float32Array(8))).toBe(0);
    expect(peakLevel([])).toBe(0);
  });
});

describe("sameSet", () => {
  it("內容相同才算一樣", () => {
    expect(sameSet(new Set(["a", "b"]), new Set(["b", "a"]))).toBe(true);
    expect(sameSet(new Set(["a"]), new Set(["a", "b"]))).toBe(false);
    expect(sameSet(new Set(["a"]), new Set(["b"]))).toBe(false);
    expect(sameSet(new Set(), new Set())).toBe(true);
  });
});
