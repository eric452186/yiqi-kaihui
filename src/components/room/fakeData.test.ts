import { describe, expect, it } from "vitest";
import { SUPPORTED_LANG_CODES } from "@/lib/translationLanguages";
import { FAKE_CAPTION_SPEAKERS, FAKE_UTTERANCES, fakeCaptionsFor } from "./fakeData";

describe("假字幕資料完整性", () => {
  it("每句假字幕都有講者語言以外的 12 種譯文", () => {
    for (const utterance of FAKE_UTTERANCES) {
      const speaker = FAKE_CAPTION_SPEAKERS.find((p) => p.id === utterance.speakerId)!;
      expect(speaker, utterance.id).toBeTruthy();
      for (const lang of SUPPORTED_LANG_CODES) {
        if (lang === speaker.lang) continue;
        expect(utterance.text[lang], `${utterance.id} → ${lang}`).toBeTruthy();
      }
    }
  });
});

describe("fakeCaptionsFor（照語言規則）", () => {
  it("選原文：沒有字幕", () => {
    expect(fakeCaptionsFor("none")).toEqual([]);
  });

  it("選日文：3 段日文字幕，名字列用講者的原文語言", () => {
    const segments = fakeCaptionsFor("ja");
    expect(segments).toHaveLength(3);
    expect(segments.map((s) => s.speakerName)).toEqual(["Emily Carter", "陳怡君", "陳怡君"]);
    expect(segments[1].sourceLang).toBe("zh-Hant");
    expect(segments[1].text).toBe("では、まず今四半期の進捗を見ていきましょう。");
  });

  it("選英文：英文講者的話不顯示（同語言）", () => {
    const segments = fakeCaptionsFor("en");
    expect(segments.map((s) => s.speakerName)).toEqual(["陳怡君", "陳怡君"]);
  });

  it("選繁體中文：中文講者的話不顯示，只剩英文講者", () => {
    const segments = fakeCaptionsFor("zh-Hant");
    expect(segments.map((s) => s.speakerName)).toEqual(["Emily Carter"]);
  });

  it("簡體中文和繁體中文是不同語言，照翻", () => {
    expect(fakeCaptionsFor("zh-Hans")).toHaveLength(3);
  });
});
