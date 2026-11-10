import { describe, expect, it } from "vitest";
import { generateMeetingCode, isValidMeetingCode, parseMeetingInput } from "./meetingCode";

describe("generateMeetingCode", () => {
  it("產生 abc-defg-hij 格式（小寫 3-4-3）", () => {
    for (let i = 0; i < 200; i++) {
      expect(generateMeetingCode()).toMatch(/^[a-z]{3}-[a-z]{4}-[a-z]{3}$/);
    }
  });

  it("使用傳入的亂數來源", () => {
    let n = 0;
    const sequence = (max: number) => n++ % max;
    expect(generateMeetingCode(sequence)).toBe("abc-defg-hij");
    expect(generateMeetingCode(() => 25)).toBe("zzz-zzzz-zzz");
  });

  it("每次產生的代碼不同", () => {
    const codes = new Set(Array.from({ length: 50 }, () => generateMeetingCode()));
    expect(codes.size).toBe(50);
  });
});

describe("isValidMeetingCode", () => {
  it.each(["abc-defg-hij", "zzz-aaaa-mmm"])("接受 %s", (code) => {
    expect(isValidMeetingCode(code)).toBe(true);
  });

  it.each(["", "abc-defg-hi", "abcd-efg-hij", "ABC-DEFG-HIJ", "abc-def1-hij", "abcdefghij", " abc-defg-hij"])(
    "拒絕 %j",
    (code) => {
      expect(isValidMeetingCode(code)).toBe(false);
    },
  );
});

describe("parseMeetingInput", () => {
  it.each([
    ["abc-defg-hij", "abc-defg-hij"],
    ["  abc-defg-hij  ", "abc-defg-hij"],
    ["ABC-DEFG-HIJ", "abc-defg-hij"],
    ["abcdefghij", "abc-defg-hij"],
    ["abc defg hij", "abc-defg-hij"],
    ["http://localhost:3000/abc-defg-hij", "abc-defg-hij"],
    ["https://example.com/abc-defg-hij?debug=1#x", "abc-defg-hij"],
    ["https://example.com/abc-defg-hij/", "abc-defg-hij"],
    ["localhost:3000/abc-defg-hij", "abc-defg-hij"],
    ["example.vercel.app/ABC-DEFG-HIJ", "abc-defg-hij"],
  ])("%j → %s", (input, expected) => {
    expect(parseMeetingInput(input)).toBe(expected);
  });

  it.each(["", "   ", "hello", "abc-defg", "https://example.com/", "https://example.com/session/123", "abc-defg-hij-klm", "http://"])(
    "無法辨識 %j → null",
    (input) => {
      expect(parseMeetingInput(input)).toBeNull();
    },
  );
});
