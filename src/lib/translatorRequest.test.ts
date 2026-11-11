import { describe, expect, it } from "vitest";
import { bearerToken, dispatchCreatedAtMs, parseTranslatorRequest } from "./translatorRequest";

describe("parseTranslatorRequest（POST /api/translator）", () => {
  it("合法的會議代碼", () => {
    expect(parseTranslatorRequest({ room: "abc-defg-hij" })).toEqual({ ok: true, room: "abc-defg-hij" });
  });

  it("不接受格式不對的內容", () => {
    for (const body of [null, "abc-defg-hij", [], {}, { room: "ABC-DEFG-HIJ" }, { room: "../x" }, { room: 1 }]) {
      expect(parseTranslatorRequest(body).ok, JSON.stringify(body)).toBe(false);
    }
  });
});

describe("bearerToken", () => {
  it("取出 Bearer token", () => {
    expect(bearerToken("Bearer eyJhbGc.eyJzdWIi.c2ln")).toBe("eyJhbGc.eyJzdWIi.c2ln");
    expect(bearerToken("  Bearer abc-123_x  ")).toBe("abc-123_x");
  });

  it("格式不對：null", () => {
    for (const header of [null, "", "Bearer", "Basic abc", "Bearer a b", "Bearer <script>"]) {
      expect(bearerToken(header), String(header)).toBeNull();
    }
  });
});

describe("dispatchCreatedAtMs（LiveKit 派送的建立時間 → 毫秒）", () => {
  const ms = 1_762_800_000_000; // 2025-11 左右
  it("奈秒、微秒、毫秒、秒都換成毫秒", () => {
    expect(dispatchCreatedAtMs(BigInt(ms) * BigInt(1_000_000))).toBe(ms);
    expect(dispatchCreatedAtMs(ms * 1_000)).toBe(ms);
    expect(dispatchCreatedAtMs(ms)).toBe(ms);
    expect(dispatchCreatedAtMs(ms / 1_000)).toBe(ms);
  });

  it("沒有時間：null", () => {
    expect(dispatchCreatedAtMs(undefined)).toBeNull();
    expect(dispatchCreatedAtMs(BigInt(0))).toBeNull();
    expect(dispatchCreatedAtMs(null)).toBeNull();
  });
});
