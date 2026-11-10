import { describe, expect, it } from "vitest";
import { DEFAULT_MEDIA_PREFS, parseMediaPrefs, serializeMediaPrefs } from "./mediaPrefs";

describe("parseMediaPrefs", () => {
  it("沒有存過：麥克風與鏡頭預設開啟、裝置用預設", () => {
    expect(parseMediaPrefs(null)).toEqual({
      micOn: true,
      camOn: true,
      micId: "",
      speakerId: "",
      camId: "",
    });
  });

  it("存過再讀回來內容一樣", () => {
    const prefs = { micOn: false, camOn: true, micId: "default", speakerId: "abc", camId: "x1" };
    expect(parseMediaPrefs(serializeMediaPrefs(prefs))).toEqual(prefs);
  });

  it("內容壞掉時用預設值", () => {
    for (const raw of ["", "{", "null", "[]", "42", '"x"']) {
      expect(parseMediaPrefs(raw), raw).toEqual(DEFAULT_MEDIA_PREFS);
    }
  });

  it("個別欄位型別不對就用該欄位的預設值", () => {
    expect(
      parseMediaPrefs(JSON.stringify({ micOn: "no", camOn: false, micId: 5, camId: "x".repeat(300) })),
    ).toEqual({ ...DEFAULT_MEDIA_PREFS, camOn: false });
  });
});
