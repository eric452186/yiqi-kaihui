import { describe, expect, it } from "vitest";
import {
  ICE_DOWN_GRACE_MS,
  RECONNECT_GIVE_UP_MS,
  RECONNECT_INTERVAL_MS,
  iceDownSince,
  iceLooksDown,
  isIceDown,
  nextReconnectDelay,
} from "./reconnect";

const noJitter = () => 0;

describe("nextReconnectDelay（LiveKit 斷線後的重連間隔）", () => {
  it("前幾次照 LiveKit 預設：0、0.3、1.2、2.7、4.8 秒", () => {
    expect([0, 1, 2, 3, 4].map((n) => nextReconnectDelay(n, 0, noJitter))).toEqual([
      0, 300, 1_200, 2_700, 4_800,
    ]);
  });

  it("之後每 5 秒一次（第 3 次起加最多 1 秒隨機時間）", () => {
    expect(nextReconnectDelay(5, 10_000, noJitter)).toBe(RECONNECT_INTERVAL_MS);
    expect(nextReconnectDelay(30, 120_000, noJitter)).toBe(RECONNECT_INTERVAL_MS);
    expect(nextReconnectDelay(1, 0, () => 0.9)).toBe(300);
    expect(nextReconnectDelay(6, 20_000, () => 0.5)).toBe(RECONNECT_INTERVAL_MS + 500);
  });

  it("斷線滿 3 分鐘就放棄；快到 3 分鐘時最後一次不會超過", () => {
    expect(nextReconnectDelay(40, RECONNECT_GIVE_UP_MS, noJitter)).toBeNull();
    expect(nextReconnectDelay(40, RECONNECT_GIVE_UP_MS + 1, noJitter)).toBeNull();
    expect(nextReconnectDelay(40, RECONNECT_GIVE_UP_MS - 1_000, noJitter)).toBe(1_000);
  });

  it("比 LiveKit 預設（約 1 分鐘、10 次）撐得久", () => {
    let elapsed = 0;
    let retries = 0;
    for (;;) {
      const delay = nextReconnectDelay(retries, elapsed, noJitter);
      if (delay === null) break;
      elapsed += delay;
      retries += 1;
    }
    expect(retries).toBeGreaterThan(30);
    expect(elapsed).toBe(RECONNECT_GIVE_UP_MS);
  });
});

describe("WebRTC 連線斷線偵測（「Wi-Fi 連著但其實沒網路」）", () => {
  it("disconnected、failed 算斷線；closed（換掉的舊連線）、checking、connected 不算", () => {
    expect(["disconnected", "failed"].every(isIceDown)).toBe(true);
    expect(["closed", "new", "checking", "connected", "completed"].some(isIceDown)).toBe(false);
  });

  it("任何一條斷線就開始計時，持續 2 秒才當成網路中斷", () => {
    let since = iceDownSince(["connected", "connected"], null, 1_000);
    expect(since).toBeNull();
    since = iceDownSince(["connected", "disconnected"], since, 2_000);
    expect(since).toBe(2_000);
    expect(iceLooksDown(since, 2_000 + ICE_DOWN_GRACE_MS - 1)).toBe(false);
    since = iceDownSince(["failed", "disconnected"], since, 3_500);
    expect(since).toBe(2_000); // 沿用開始的時間
    expect(iceLooksDown(since, 2_000 + ICE_DOWN_GRACE_MS)).toBe(true);
    since = iceDownSince(["connected", "connected"], since, 5_000);
    expect(since).toBeNull();
    expect(iceLooksDown(since, 5_000)).toBe(false);
  });

  it("沒有任何連線時不算斷線", () => {
    expect(iceDownSince([], null, 1_000)).toBeNull();
  });
});
