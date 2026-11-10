import { describe, expect, it } from "vitest";
import { MAX_NAME_LENGTH } from "./config";
import { parseTokenRequest } from "./tokenRequest";

describe("parseTokenRequest", () => {
  it("合法的會議代碼與名字：名字去掉前後空白", () => {
    expect(parseTokenRequest({ room: "abc-defg-hij", name: "  陳怡君 " })).toEqual({
      ok: true,
      value: { room: "abc-defg-hij", name: "陳怡君" },
    });
  });

  it("不接受非物件的內容", () => {
    for (const body of [null, undefined, "abc", 42, ["abc-defg-hij"]]) {
      expect(parseTokenRequest(body).ok).toBe(false);
    }
  });

  it("房間必須是標準格式的會議代碼", () => {
    for (const room of ["", "ABC-DEFG-HIJ", "abcdefghij", "abc-defg-hi", "../x", 123, undefined]) {
      expect(parseTokenRequest({ room, name: "Amy" }), String(room)).toMatchObject({ ok: false });
    }
  });

  it("名字不能空白", () => {
    expect(parseTokenRequest({ room: "abc-defg-hij", name: "   " }).ok).toBe(false);
    expect(parseTokenRequest({ room: "abc-defg-hij" }).ok).toBe(false);
    expect(parseTokenRequest({ room: "abc-defg-hij", name: 5 }).ok).toBe(false);
  });

  it("名字不能含控制字元", () => {
    expect(parseTokenRequest({ room: "abc-defg-hij", name: "A\nB" }).ok).toBe(false);
  });

  it(`名字最多 ${MAX_NAME_LENGTH} 個字（以字元計，emoji 算一個）`, () => {
    const max = "字".repeat(MAX_NAME_LENGTH);
    expect(parseTokenRequest({ room: "abc-defg-hij", name: max }).ok).toBe(true);
    expect(parseTokenRequest({ room: "abc-defg-hij", name: `${max}字` }).ok).toBe(false);
    expect(parseTokenRequest({ room: "abc-defg-hij", name: "😀".repeat(MAX_NAME_LENGTH) }).ok).toBe(
      true,
    );
  });
});
