import { describe, expect, it } from "vitest";
import {
  appendCaption,
  CAPTION_TOPIC,
  captionSpeakerLabel,
  finishSegmentsNotTranslating,
  isTrustedCaptionSender,
  MAX_CAPTION_SEGMENTS,
  parseCaptionChunk,
  rememberSourceLang,
  shouldShowCaption,
  type CaptionChunk,
  type CaptionFilter,
  type CaptionSegment,
} from "./captions";
import { NATIVE_LANG } from "./config";
import type { ListenMode } from "./listening";

const A = "speaker-a";
const B = "speaker-b";
const ME = "me";

function chunk(text: string, overrides: Partial<CaptionChunk> = {}): CaptionChunk {
  return {
    speakerIdentity: A,
    targetLang: "ja",
    sourceLang: "zh",
    final: false,
    text,
    ...overrides,
  };
}

/** 依序把字幕接起來（每則訊息的 id 用流水號）。 */
function feed(chunks: readonly CaptionChunk[], start: readonly CaptionSegment[] = []) {
  let segments = start;
  chunks.forEach((c, index) => {
    segments = appendCaption(segments, c, {
      id: `stream-${index}`,
      speakerName: c.speakerIdentity === A ? "小美" : "Emily",
    });
  });
  return segments;
}

function texts(segments: readonly CaptionSegment[]) {
  return segments.map((segment) => [segment.speakerName, segment.text, segment.final]);
}

describe("CAPTION_TOPIC", () => {
  it("沿用範例的 lk.translation（和 translator/src/session.py 一致）", () => {
    expect(CAPTION_TOPIC).toBe("lk.translation");
    expect(MAX_CAPTION_SEGMENTS).toBe(3);
  });
});

describe("parseCaptionChunk", () => {
  it("讀出講者、譯文語言、原文語言、final 與文字（文字不修剪）", () => {
    expect(
      parseCaptionChunk(
        { target_lang: "ja", source_identity: A, source_lang: "zh", final: "false" },
        "agent-x",
        " 今日は",
      ),
    ).toEqual({ speakerIdentity: A, targetLang: "ja", sourceLang: "zh", final: false, text: " 今日は" });
  });

  it("final＝\"true\" 才是一句結束；其他值都不是", () => {
    const attributes = { target_lang: "ja", source_identity: A };
    expect(parseCaptionChunk({ ...attributes, final: "true" }, A, "")?.final).toBe(true);
    for (const final of ["false", "TRUE", "1", ""]) {
      expect(parseCaptionChunk({ ...attributes, final }, A, "x")?.final).toBe(false);
    }
    expect(parseCaptionChunk(attributes, A, "x")?.final).toBe(false);
  });

  it("沒有 source_lang（Agent 還沒偵測到）→ null", () => {
    expect(parseCaptionChunk({ target_lang: "ja", source_identity: A }, A, "x")?.sourceLang).toBeNull();
    expect(
      parseCaptionChunk({ target_lang: "ja", source_identity: A, source_lang: " " }, A, "x")?.sourceLang,
    ).toBeNull();
  });

  it("沒有 source_identity 時用送出者當講者", () => {
    expect(parseCaptionChunk({ target_lang: "en" }, B, "Hi")?.speakerIdentity).toBe(B);
  });

  it("缺少譯文語言或講者 → null（不顯示）", () => {
    expect(parseCaptionChunk(undefined, A, "x")).toBeNull();
    expect(parseCaptionChunk({ source_identity: A }, A, "x")).toBeNull();
    expect(parseCaptionChunk({ target_lang: " " }, A, "x")).toBeNull();
    expect(parseCaptionChunk({ target_lang: "ja" }, "", "x")).toBeNull();
  });
});

describe("isTrustedCaptionSender", () => {
  const c = chunk("こんにちは");

  it("翻譯 Agent 送的 → 採用", () => {
    expect(isTrustedCaptionSender(c, { identity: "agent-x", isAgent: true })).toBe(true);
  });

  it("送出者就是講者（Agent 代講者送出）→ 採用", () => {
    expect(isTrustedCaptionSender(c, { identity: A, isAgent: false })).toBe(true);
  });

  it("別人冒用講者名義送的 → 不採用", () => {
    expect(isTrustedCaptionSender(c, { identity: B, isAgent: false })).toBe(false);
  });
});

describe("shouldShowCaption（字幕過濾，照語言規則）", () => {
  function filter(overrides: Partial<CaptionFilter> = {}): CaptionFilter {
    return {
      myLang: "ja",
      myIdentity: ME,
      listening: new Map<string, ListenMode>([[A, "translation"]]),
      ...overrides,
    };
  }

  it("我選日文、正在聽 A 的日文 AI 譯音 → 顯示 A 的日文字幕", () => {
    expect(shouldShowCaption(chunk("こんにちは"), filter())).toBe(true);
  });

  it("我選原文 → 沒有字幕", () => {
    expect(shouldShowCaption(chunk("こんにちは"), filter({ myLang: NATIVE_LANG }))).toBe(false);
  });

  it("只顯示 target_lang＝我的語言（其他人要的語言不顯示）", () => {
    expect(shouldShowCaption(chunk("Hello", { targetLang: "en" }), filter())).toBe(false);
    expect(shouldShowCaption(chunk("你好", { targetLang: "zh-Hant" }), filter())).toBe(false);
  });

  it("自己說的話不顯示（例如我剛換語言，Agent 那條翻譯還沒關）", () => {
    const listening = new Map<string, ListenMode>([[ME, "translation"]]);
    expect(shouldShowCaption(chunk("こんにちは", { speakerIdentity: ME }), filter({ listening }))).toBe(
      false,
    );
  });

  it.each(["original", "waiting", "fallback"] as const)(
    "沒在聽這位講者的 AI 譯音（%s）→ 沒有字幕（同語言聽原聲、備援、等譯音）",
    (mode) => {
      const listening = new Map<string, ListenMode>([[A, mode]]);
      expect(shouldShowCaption(chunk("こんにちは"), filter({ listening }))).toBe(false);
    },
  );

  it("講者已經不在會議裡 → 沒有字幕", () => {
    expect(shouldShowCaption(chunk("こんにちは"), filter({ listening: new Map() }))).toBe(false);
  });
});

describe("appendCaption（分段組合）", () => {
  it("同一句分段到達時接在同一行（中文、日文不加空格）", () => {
    const segments = feed([chunk("今日は新製品"), chunk("の発売計画"), chunk("について話し")]);
    expect(texts(segments)).toEqual([["小美", "今日は新製品の発売計画について話し", false]]);
  });

  it("英文片段自帶空格，原樣接起來；新的一段去掉開頭空格", () => {
    const segments = feed([
      chunk(" Hello everyone,", { targetLang: "en" }),
      chunk(" today we're going to discuss", { targetLang: "en" }),
      chunk(" the launch plan.", { targetLang: "en", final: true }),
      chunk(" First, please", { targetLang: "en" }),
    ]);
    expect(texts(segments)).toEqual([
      ["小美", "Hello everyone, today we're going to discuss the launch plan.", true],
      ["小美", "First, please", false],
    ]);
  });

  it("final 後換新一段：句尾那則訊息帶著文字", () => {
    const segments = feed([
      chunk("皆さん、"),
      chunk("こんにちは。", { final: true }),
      chunk("今日は"),
    ]);
    expect(texts(segments)).toEqual([
      ["小美", "皆さん、こんにちは。", true],
      ["小美", "今日は", false],
    ]);
    expect(segments.map((segment) => segment.id)).toEqual(["stream-0", "stream-2"]);
  });

  it("沒有文字的結束標記（講者停頓）讓那段結束，下一則換新一段", () => {
    const segments = feed([
      chunk("สวัสดีครับ", { targetLang: "th" }),
      chunk("", { targetLang: "th", final: true }),
      chunk("วันนี้", { targetLang: "th" }),
    ]);
    expect(texts(segments)).toEqual([
      ["小美", "สวัสดีครับ", true],
      ["小美", "วันนี้", false],
    ]);
  });

  it("沒有進行中的段落時：結束標記、只有空白或標點都不開新段（回傳原本的陣列）", () => {
    const start = feed([chunk("こんにちは。", { final: true })]);
    for (const c of [chunk("", { final: true }), chunk(" "), chunk("。", { final: true }), chunk("")]) {
      expect(appendCaption(start, c, { id: "x", speakerName: "小美" })).toBe(start);
    }
  });

  it("進行中的段落：空白照樣接上（不會黏在一起）", () => {
    const segments = feed([chunk("Hello", { targetLang: "en" }), chunk(" ", { targetLang: "en" }), chunk("world", { targetLang: "en" })]);
    expect(texts(segments)).toEqual([["小美", "Hello world", false]]);
  });

  it("兩位講者同時說話：各自接在自己的那段", () => {
    const segments = feed([
      chunk("今日は"),
      chunk("Thank", { speakerIdentity: B, sourceLang: "en" }),
      chunk("いい天気ですね。", { final: true }),
      chunk(" you.", { speakerIdentity: B, sourceLang: "en", final: true }),
    ]);
    expect(texts(segments)).toEqual([
      ["小美", "今日はいい天気ですね。", true],
      ["Emily", "Thank you.", true],
    ]);
  });

  it("最多保留最近 3 段，舊的丟掉", () => {
    const segments = feed(
      ["一。", "二。", "三。", "四。", "五。"].map((text) => chunk(text, { final: true })),
    );
    expect(segments.map((segment) => segment.text)).toEqual(["三。", "四。", "五。"]);
  });

  it("原文語言：用這段第一個帶 source_lang 的訊息，之後不變", () => {
    const segments = feed([
      chunk("皆さん、", { sourceLang: null }),
      chunk("おはよう", { sourceLang: "en" }),
      chunk("ございます。", { sourceLang: "zh", final: true }),
      chunk("今日は", { sourceLang: "zh" }),
    ]);
    expect(segments.map((segment) => segment.sourceLang)).toEqual(["en", "zh"]);
  });

  it("不修改傳入的陣列", () => {
    const start = feed([chunk("今日は")]);
    const copy = structuredClone(start);
    appendCaption(start, chunk("新製品"), { id: "x", speakerName: "小美" });
    appendCaption(start, chunk("明日。", { speakerIdentity: B, final: true }), { id: "y", speakerName: "Emily" });
    expect(start).toEqual(copy);
  });
});

describe("finishSegmentsNotTranslating", () => {
  const segments = feed([chunk("今日は"), chunk("Thank", { speakerIdentity: B })]);

  it("還在聽 AI 譯音 → 不變（回傳原本的陣列）", () => {
    const listening = new Map<string, ListenMode>([
      [A, "translation"],
      [B, "translation"],
    ]);
    expect(finishSegmentsNotTranslating(segments, listening)).toBe(segments);
  });

  it("不再聽某位講者的 AI 譯音（改聽原聲、離開）→ 他的那段結束，之後換新一段", () => {
    const listening = new Map<string, ListenMode>([[A, "original"]]);
    const finished = finishSegmentsNotTranslating(segments, listening);
    expect(texts(finished)).toEqual([
      ["小美", "今日は", true],
      ["Emily", "Thank", true],
    ]);
    const next = appendCaption(finished, chunk("明日"), { id: "z", speakerName: "小美" });
    expect(texts(next).at(-1)).toEqual(["小美", "明日", false]);
  });
});

describe("rememberSourceLang（講者標籤「翻譯自Z」）", () => {
  it("記下每位講者最近偵測到的原文語言；講者換語言時跟著變", () => {
    let langs: ReadonlyMap<string, string> = new Map();
    langs = rememberSourceLang(langs, chunk("x", { sourceLang: "zh" }));
    langs = rememberSourceLang(langs, chunk("y", { speakerIdentity: B, sourceLang: "en" }));
    expect([...langs]).toEqual([
      [A, "zh"],
      [B, "en"],
    ]);
    langs = rememberSourceLang(langs, chunk("z", { sourceLang: "en" }));
    expect(langs.get(A)).toBe("en");
  });

  it("沒有偵測結果或沒變 → 回傳原本的 Map", () => {
    const langs: ReadonlyMap<string, string> = new Map([[A, "zh"]]);
    expect(rememberSourceLang(langs, chunk("x", { sourceLang: null }))).toBe(langs);
    expect(rememberSourceLang(langs, chunk("x", { sourceLang: "zh" }))).toBe(langs);
  });
});

describe("captionSpeakerLabel（名字列與原文語言名稱對照）", () => {
  it.each([
    // Gemini 的 inputTranscription.languageCode 實測是主要代碼：zh、en、ja。
    ["zh", "小美（原文語言：中文）"],
    ["en", "小美（原文語言：英文）"],
    ["ja", "小美（原文語言：日文）"],
    ["ko", "小美（原文語言：韓文）"],
    // 有地區或文字的代碼用第一段對照（CLAUDE.md：zh-* → 中文、pt-* → 葡萄牙文）。
    ["zh-Hant", "小美（原文語言：中文）"],
    ["zh-TW", "小美（原文語言：中文）"],
    ["pt-PT", "小美（原文語言：葡萄牙文）"],
    ["es-419", "小美（原文語言：西班牙文）"],
    ["th", "小美（原文語言：泰文）"],
  ])("偵測到 %s →「%s」", (sourceLang, label) => {
    expect(captionSpeakerLabel("小美", sourceLang)).toBe(label);
  });

  it.each([null, "", "ru", "ar", "none"])("沒有原文語言或對不到（%j）→ 只顯示名字", (sourceLang) => {
    expect(captionSpeakerLabel("小美", sourceLang)).toBe("小美");
  });
});

describe("整段流程：Agent 送出的字幕 → 過濾 → 分段", () => {
  it("A 說中文、我選日文：日文字幕一句一段、名字列「小美（原文語言：中文）」、最多 3 段", () => {
    const filter: CaptionFilter = {
      myLang: "ja",
      myIdentity: ME,
      listening: new Map<string, ListenMode>([[A, "translation"]]),
    };
    // 和 translator/tests/test_session.py 一樣的訊息順序（Gemini 實測），另外夾雜英文聽眾的字幕。
    const messages: [Record<string, string>, string][] = [
      [{ final: "true", source_lang: "zh" }, "皆さん、こんにちは。"],
      [{ final: "false", source_lang: "zh" }, "今日は新製品"],
      [{ target_lang: "en", final: "false", source_lang: "zh" }, "Today we"],
      [{ final: "false", source_lang: "zh" }, "の発売計画について話し"],
      [{ final: "true", source_lang: "zh" }, "合います。"],
      [{ final: "false", source_lang: "zh" }, "まず"],
      [{ final: "true", source_lang: "zh" }, ""],
      [{ final: "false", source_lang: "zh" }, "今期の売上"],
    ];
    let segments: readonly CaptionSegment[] = [];
    messages.forEach(([attributes, text], index) => {
      const c = parseCaptionChunk(
        { target_lang: "ja", source_identity: A, ...attributes },
        A,
        text,
      );
      if (!c || !shouldShowCaption(c, filter)) return;
      segments = appendCaption(segments, c, { id: `s${index}`, speakerName: "小美" });
    });
    expect(segments.map((s) => [captionSpeakerLabel(s.speakerName, s.sourceLang), s.text, s.final])).toEqual([
      ["小美（原文語言：中文）", "今日は新製品の発売計画について話し合います。", true],
      ["小美（原文語言：中文）", "まず", true],
      ["小美（原文語言：中文）", "今期の売上", false],
    ]);
  });
});
