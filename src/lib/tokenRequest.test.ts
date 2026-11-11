import { describe, expect, it } from "vitest";
import { MAX_NAME_LENGTH } from "./config";
import { MAX_REQUEST_BYTES, parseJsonBody, parseTokenRequest } from "./tokenRequest";

describe("parseJsonBody（階段 5：API 請求內容最多 2 KB）", () => {
  it("合法的 JSON", () => {
    expect(parseJsonBody('{"room":"abc-defg-hij"}', "23")).toEqual({
      ok: true,
      value: { room: "abc-defg-hij" },
    });
  });

  it("不是 JSON 或沒有內容：400", () => {
    expect(parseJsonBody("not json")).toMatchObject({ ok: false, status: 400 });
    expect(parseJsonBody(null)).toMatchObject({ ok: false, status: 400 });
  });

  it("太大：413（Content-Length 先擋，或實際內容超過）", () => {
    expect(parseJsonBody("{}", String(MAX_REQUEST_BYTES + 1))).toMatchObject({ ok: false, status: 413 });
    const big = JSON.stringify({ name: "x".repeat(MAX_REQUEST_BYTES) });
    expect(parseJsonBody(big)).toMatchObject({ ok: false, status: 413 });
    // 以位元組計：中文一個字 3 個位元組。
    const chinese = JSON.stringify({ name: "字".repeat(700) });
    expect(parseJsonBody(chinese)).toMatchObject({ ok: false, status: 413 });
  });
});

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
