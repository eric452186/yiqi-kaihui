import { describe, expect, it } from "vitest";
import { NATIVE_LANG } from "./config";
import { strings } from "./strings";
import {
  getSourceLanguageLabel,
  PREFERRED_LANG_OPTIONS,
  SUPPORTED_LANG_CODES,
} from "./translationLanguages";

describe("SUPPORTED_LANG_CODES", () => {
  it("和 CLAUDE.md 支援語言表一致（13 種、順序相同）", () => {
    expect(SUPPORTED_LANG_CODES).toEqual([
      "zh-Hant",
      "zh-Hans",
      "en",
      "ja",
      "ko",
      "es",
      "fr",
      "de",
      "it",
      "pt-BR",
      "vi",
      "th",
      "id",
    ]);
  });

  it("每種語言都有顯示名稱與原文語言名稱", () => {
    for (const code of SUPPORTED_LANG_CODES) {
      expect(strings.languages[code]).toBeTruthy();
      expect(getSourceLanguageLabel(code)).toBeTruthy();
    }
  });
});

describe("PREFERRED_LANG_OPTIONS", () => {
  it("第一個選項是原文（none），之後是 13 種語言", () => {
    expect(PREFERRED_LANG_OPTIONS[0]).toEqual({ value: NATIVE_LANG, label: "原文" });
    expect(PREFERRED_LANG_OPTIONS.map((o) => o.value).slice(1)).toEqual([...SUPPORTED_LANG_CODES]);
    expect(PREFERRED_LANG_OPTIONS.find((o) => o.value === "pt-BR")?.label).toBe("葡萄牙文（巴西）");
  });
});

describe("getSourceLanguageLabel", () => {
  it.each([
    ["zh-Hant", "中文"],
    ["zh-Hans", "中文"],
    ["zh-TW", "中文"],
    ["zh", "中文"],
    ["ZH-hant", "中文"],
    ["en", "英文"],
    ["en-US", "英文"],
    ["ja-JP", "日文"],
    ["ko", "韓文"],
    ["es-419", "西班牙文"],
    ["fr-CA", "法文"],
    ["de", "德文"],
    ["it", "義大利文"],
    ["pt-BR", "葡萄牙文"],
    ["pt-PT", "葡萄牙文"],
    ["pt_BR", "葡萄牙文"],
    ["vi", "越南文"],
    ["th", "泰文"],
    ["id", "印尼文"],
  ])("%s → %s", (code, label) => {
    expect(getSourceLanguageLabel(code)).toBe(label);
  });

  it.each([undefined, null, "", " ", "none", "ar", "toString", "constructor", "-en"])(
    "對不到 %j → null",
    (code) => {
      expect(getSourceLanguageLabel(code)).toBeNull();
    },
  );
});
