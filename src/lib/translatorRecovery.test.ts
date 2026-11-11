import { describe, expect, it } from "vitest";
import {
  AGENT_MISSING_MS,
  AGENT_NEVER_SEEN_MS,
  RECOVERY_RETRY_MS,
  translatorRecoveryDueAt,
  type TranslatorRecoveryState,
} from "./translatorRecovery";

const base: TranslatorRecoveryState = {
  connected: true,
  agentPresent: false,
  agentSeen: true,
  missingSince: 10_000,
  lastRequestAt: null,
  now: 10_000,
};

describe("translatorRecoveryDueAt（翻譯 Agent 不見時何時叫回）", () => {
  it("Agent 在房間：不用叫回", () => {
    expect(translatorRecoveryDueAt({ ...base, agentPresent: true, missingSince: null })).toBeNull();
  });

  it("Agent 曾經在、現在不見了：10 秒後叫回（加上每個人的隨機延遲）", () => {
    expect(translatorRecoveryDueAt(base)).toBe(10_000 + AGENT_MISSING_MS);
    expect(translatorRecoveryDueAt({ ...base, jitterMs: 1_500 })).toBe(10_000 + AGENT_MISSING_MS + 1_500);
  });

  it("進會議後一直沒看到 Agent（會議剛開始 Agent 要幾秒才進房）：等 20 秒", () => {
    expect(translatorRecoveryDueAt({ ...base, agentSeen: false })).toBe(10_000 + AGENT_NEVER_SEEN_MS);
  });

  it("重新連線中不請求", () => {
    expect(translatorRecoveryDueAt({ ...base, connected: false })).toBeNull();
  });

  it("請求過後 Agent 還沒回來：30 秒後再請求一次", () => {
    const lastRequestAt = 10_000 + AGENT_MISSING_MS;
    expect(translatorRecoveryDueAt({ ...base, lastRequestAt, now: lastRequestAt + 1 })).toBe(
      lastRequestAt + RECOVERY_RETRY_MS,
    );
  });
});
