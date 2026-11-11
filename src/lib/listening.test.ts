import { describe, expect, it } from "vitest";
import { NATIVE_LANG } from "./config";
import {
  FALLBACK_WAIT_MS,
  needsTranslation,
  parseTranslationTrackName,
  pickTranslatorAgent,
  planListening,
  shouldSubscribe,
  translationChipFor,
  translationTrackName,
  type ListeningInput,
  type ListenMode,
  type RemotePublication,
  type RemoteSpeaker,
  type SpeakerListening,
} from "./listening";

const A = "speaker-a";
const B = "speaker-b";
const ME = "me";
const T0 = 1_000_000;

function speaker(identity: string, lang: string | undefined, speaking = false): RemoteSpeaker {
  return { identity, lang, speaking };
}

function plan(input: Partial<ListeningInput>) {
  return planListening({
    myLang: "ja",
    speakers: [],
    agentPresent: true,
    translationTracks: new Set(),
    waitStartedAt: new Map(),
    now: T0,
    ...input,
  });
}

function modeOf(result: ReturnType<typeof planListening>, identity = A): ListenMode | undefined {
  return result.speakers.get(identity)?.mode;
}

describe("translationTrackName／parseTranslationTrackName", () => {
  it("tx:<講者>:<語言>，可以互相轉換", () => {
    const name = translationTrackName(A, "zh-Hant");
    expect(name).toBe("tx:speaker-a:zh-Hant");
    expect(parseTranslationTrackName(name)).toEqual({ speakerIdentity: A, targetLang: "zh-Hant" });
  });

  it("identity 有冒號時，最後一段是語言", () => {
    expect(parseTranslationTrackName("tx:a:b:c:pt-BR")).toEqual({
      speakerIdentity: "a:b:c",
      targetLang: "pt-BR",
    });
  });

  it.each(["", "mic", "microphone", "tx:", "tx:only", "tx::ja", "tx:a:", "TX:a:ja"])(
    "不是譯音音軌：%j",
    (name) => {
      expect(parseTranslationTrackName(name)).toBeNull();
    },
  );
});

describe("needsTranslation", () => {
  it.each([
    [NATIVE_LANG, "zh-Hant", false],
    [NATIVE_LANG, NATIVE_LANG, false],
    [NATIVE_LANG, undefined, false],
    ["ja", "ja", false],
    ["ja", "zh-Hant", true],
    ["ja", NATIVE_LANG, true],
    ["ja", undefined, true],
    ["ja", "xx", true],
  ] as const)("我 %s、講者 %s → %s", (myLang, speakerLang, expected) => {
    expect(needsTranslation(myLang, speakerLang)).toBe(expected);
  });
});

describe("planListening：語言規則", () => {
  const txA = translationTrackName(A, "ja");

  it("我選原文：每位講者都聽原聲（就算有譯音音軌、Agent 不在也一樣）", () => {
    for (const agentPresent of [true, false]) {
      const result = plan({
        myLang: NATIVE_LANG,
        speakers: [speaker(A, "zh-Hant", true), speaker(B, NATIVE_LANG, true)],
        agentPresent,
        translationTracks: new Set([translationTrackName(A, NATIVE_LANG), txA]),
      });
      expect(modeOf(result, A)).toBe("original");
      expect(modeOf(result, B)).toBe("original");
      expect(result.nextCheckAt).toBeNull();
    }
  });

  it("同語言：聽原聲", () => {
    const result = plan({ speakers: [speaker(A, "ja", true)], translationTracks: new Set([txA]) });
    expect(result.speakers.get(A)).toEqual({ mode: "original", trackName: null });
  });

  it("不同語言：只播 tx:<講者>:<我的語言>", () => {
    const result = plan({ speakers: [speaker(A, "zh-Hant")], translationTracks: new Set([txA]) });
    expect(result.speakers.get(A)).toEqual({ mode: "translation", trackName: txA });
  });

  it("講者選原文：也聽 AI 譯音", () => {
    const result = plan({ speakers: [speaker(A, NATIVE_LANG)], translationTracks: new Set([txA]) });
    expect(result.speakers.get(A)).toEqual({ mode: "translation", trackName: txA });
  });

  it("講者還沒設定 lang：當成原文，也聽 AI 譯音", () => {
    const result = plan({ speakers: [speaker(A, undefined)], translationTracks: new Set([txA]) });
    expect(modeOf(result)).toBe("translation");
  });

  it("別的語言或別人的譯音音軌不算", () => {
    const result = plan({
      speakers: [speaker(A, "zh-Hant")],
      translationTracks: new Set([translationTrackName(A, "ko"), translationTrackName(B, "ja")]),
    });
    expect(modeOf(result)).toBe("waiting");
  });

  it("每位講者分開判斷", () => {
    const result = plan({
      myLang: "zh-Hant",
      speakers: [speaker(A, "zh-Hant"), speaker(B, "en")],
      translationTracks: new Set([translationTrackName(B, "zh-Hant")]),
    });
    expect(modeOf(result, A)).toBe("original");
    expect(result.speakers.get(B)).toEqual({
      mode: "translation",
      trackName: translationTrackName(B, "zh-Hant"),
    });
  });
});

describe("planListening：備援", () => {
  const txA = translationTrackName(A, "ja");

  it("翻譯 Agent 不在房間：立刻改播原聲（不用等講者開口）", () => {
    const result = plan({ speakers: [speaker(A, "zh-Hant")], agentPresent: false });
    expect(modeOf(result)).toBe("fallback");
    expect(result.nextCheckAt).toBeNull();
  });

  it("Agent 在、還沒有譯音、講者沒說話：先不播、不計時", () => {
    const result = plan({ speakers: [speaker(A, "zh-Hant", false)] });
    expect(result.speakers.get(A)).toEqual({ mode: "waiting", trackName: null });
    expect(result.waitStartedAt.size).toBe(0);
    expect(result.nextCheckAt).toBeNull();
  });

  it("講者開口開始計時：未滿 5 秒先不播，滿 5 秒改播原聲", () => {
    const started = plan({ speakers: [speaker(A, "zh-Hant", true)] });
    expect(modeOf(started)).toBe("waiting");
    expect(started.waitStartedAt.get(txA)).toBe(T0);
    expect(started.nextCheckAt).toBe(T0 + FALLBACK_WAIT_MS);

    const almost = plan({
      speakers: [speaker(A, "zh-Hant", true)],
      waitStartedAt: started.waitStartedAt,
      now: T0 + FALLBACK_WAIT_MS - 1,
    });
    expect(modeOf(almost)).toBe("waiting");
    expect(almost.nextCheckAt).toBe(T0 + FALLBACK_WAIT_MS);

    const timedOut = plan({
      speakers: [speaker(A, "zh-Hant", true)],
      waitStartedAt: almost.waitStartedAt,
      now: T0 + FALLBACK_WAIT_MS,
    });
    expect(modeOf(timedOut)).toBe("fallback");
    expect(timedOut.nextCheckAt).toBeNull();
  });

  it("Agent 撤下我正在聽的譯音、講者麥克風開著：馬上開始計時，不必等 LiveKit 判斷講者在說話", () => {
    // 使用者實測（2026-11-11）：金鑰改錯後 Agent 撤下譯音，真人講話卻沒有改播原聲。
    const quiet = { ...speaker(A, "zh-Hant", false), micOn: true };
    const withdrawn = plan({ speakers: [quiet], previousTranslationTracks: new Set([txA]) });
    expect(modeOf(withdrawn)).toBe("waiting");
    expect(withdrawn.waitStartedAt.get(txA)).toBe(T0);
    expect(withdrawn.nextCheckAt).toBe(T0 + FALLBACK_WAIT_MS);
    const timedOut = plan({
      speakers: [quiet],
      waitStartedAt: withdrawn.waitStartedAt,
      now: T0 + FALLBACK_WAIT_MS,
    });
    expect(modeOf(timedOut)).toBe("fallback");
  });

  it("講者靜音後 Agent 關掉的譯音：不計時（不會冒出「無法翻譯」）", () => {
    const muted = { ...speaker(A, "zh-Hant", false), micOn: false };
    const result = plan({ speakers: [muted], previousTranslationTracks: new Set([txA]) });
    expect(modeOf(result)).toBe("waiting");
    expect(result.waitStartedAt.size).toBe(0);
    expect(result.nextCheckAt).toBeNull();
  });

  it("譯音一直都沒有（不是剛被撤下）：照舊等講者開口才計時", () => {
    const quiet = { ...speaker(A, "zh-Hant", false), micOn: true };
    const result = plan({ speakers: [quiet], previousTranslationTracks: new Set() });
    expect(result.waitStartedAt.size).toBe(0);
  });

  it("講者中途停頓不重新計時", () => {
    const started = plan({ speakers: [speaker(A, "zh-Hant", true)] });
    const paused = plan({
      speakers: [speaker(A, "zh-Hant", false)],
      waitStartedAt: started.waitStartedAt,
      now: T0 + 3_000,
    });
    expect(modeOf(paused)).toBe("waiting");
    expect(paused.waitStartedAt.get(txA)).toBe(T0);
    const later = plan({
      speakers: [speaker(A, "zh-Hant", false)],
      waitStartedAt: paused.waitStartedAt,
      now: T0 + FALLBACK_WAIT_MS,
    });
    expect(modeOf(later)).toBe("fallback");
  });

  it("備援會維持到譯音音軌出現，出現後自動切回 AI 譯音", () => {
    const fallback = plan({
      speakers: [speaker(A, "zh-Hant", false)],
      waitStartedAt: new Map([[txA, T0 - FALLBACK_WAIT_MS]]),
    });
    expect(modeOf(fallback)).toBe("fallback");
    const stillFallback = plan({
      speakers: [speaker(A, "zh-Hant", false)],
      waitStartedAt: fallback.waitStartedAt,
      now: T0 + 60_000,
    });
    expect(modeOf(stillFallback)).toBe("fallback");

    const recovered = plan({
      speakers: [speaker(A, "zh-Hant", true)],
      waitStartedAt: stillFallback.waitStartedAt,
      translationTracks: new Set([txA]),
      now: T0 + 61_000,
    });
    expect(recovered.speakers.get(A)).toEqual({ mode: "translation", trackName: txA });
    expect(recovered.waitStartedAt.size).toBe(0);
  });

  it("Agent 離開後回到房間、譯音還沒出現：維持原聲（不會突然沒聲音）", () => {
    const agentGone = plan({ speakers: [speaker(A, "zh-Hant", true)], agentPresent: false });
    expect(modeOf(agentGone)).toBe("fallback");
    const agentBack = plan({
      speakers: [speaker(A, "zh-Hant", true)],
      waitStartedAt: agentGone.waitStartedAt,
      now: T0 + 1_000,
    });
    expect(modeOf(agentBack)).toBe("fallback");
    const txBack = plan({
      speakers: [speaker(A, "zh-Hant", true)],
      waitStartedAt: agentBack.waitStartedAt,
      translationTracks: new Set([txA]),
      now: T0 + 2_000,
    });
    expect(modeOf(txBack)).toBe("translation");
  });

  it("換語言重新計時（計時跟著要等的那條譯音音軌）", () => {
    const fallbackJa = plan({
      speakers: [speaker(A, "zh-Hant", false)],
      waitStartedAt: new Map([[txA, T0 - FALLBACK_WAIT_MS]]),
    });
    expect(modeOf(fallbackJa)).toBe("fallback");
    const switchedToKo = plan({
      myLang: "ko",
      speakers: [speaker(A, "zh-Hant", false)],
      waitStartedAt: fallbackJa.waitStartedAt,
    });
    expect(modeOf(switchedToKo)).toBe("waiting");
    expect(switchedToKo.waitStartedAt.size).toBe(0);
  });

  it("不需要翻譯了（講者改成和我同語言）就清掉計時", () => {
    const started = plan({ speakers: [speaker(A, "zh-Hant", true)] });
    const sameLang = plan({
      speakers: [speaker(A, "ja", true)],
      waitStartedAt: started.waitStartedAt,
      now: T0 + FALLBACK_WAIT_MS,
    });
    expect(modeOf(sameLang)).toBe("original");
    expect(sameLang.waitStartedAt.size).toBe(0);
  });

  it("多位講者在等譯音時，下次檢查是最早到期的那一位", () => {
    const first = plan({ speakers: [speaker(A, "zh-Hant", true), speaker(B, "en", false)] });
    const second = plan({
      speakers: [speaker(A, "zh-Hant", true), speaker(B, "en", true)],
      waitStartedAt: first.waitStartedAt,
      now: T0 + 2_000,
    });
    expect(second.nextCheckAt).toBe(T0 + FALLBACK_WAIT_MS);
  });
});

describe("shouldSubscribe", () => {
  const txA = translationTrackName(A, "ja");
  const listening = (mode: ListenMode, trackName: string | null = null): SpeakerListening => ({
    mode,
    trackName,
  });
  const humanAudio: RemotePublication = {
    ownerIdentity: A,
    ownerIsAgent: false,
    kind: "audio",
    trackName: "",
  };
  const agentAudio = (trackName: string): RemotePublication => ({
    ownerIdentity: "agent-1",
    ownerIsAgent: true,
    kind: "audio",
    trackName,
  });

  it("人的鏡頭畫面一律訂閱", () => {
    for (const mode of ["original", "translation", "waiting", "fallback"] as const) {
      expect(
        shouldSubscribe(
          { ownerIdentity: A, ownerIsAgent: false, kind: "video", trackName: "" },
          new Map([[A, listening(mode)]]),
        ),
      ).toBe(true);
    }
  });

  it.each([
    ["original", true],
    ["fallback", true],
    ["translation", false],
    ["waiting", false],
  ] as const)("講者原聲：%s → %s", (mode, expected) => {
    expect(shouldSubscribe(humanAudio, new Map([[A, listening(mode, mode === "translation" ? txA : null)]]))).toBe(
      expected,
    );
  });

  it("翻譯 Agent：只訂閱我正在聽的那一條譯音", () => {
    const speakers = new Map([
      [A, listening("translation", txA)],
      [B, listening("original")],
    ]);
    expect(shouldSubscribe(agentAudio(txA), speakers)).toBe(true);
    expect(shouldSubscribe(agentAudio(translationTrackName(A, "ko")), speakers)).toBe(false);
    expect(shouldSubscribe(agentAudio(translationTrackName(B, "ja")), speakers)).toBe(false);
    // 我自己說話的譯音（我不在講者清單裡）永遠不訂閱。
    expect(shouldSubscribe(agentAudio(translationTrackName(ME, "ko")), speakers)).toBe(false);
    expect(shouldSubscribe(agentAudio("agent-voice"), speakers)).toBe(false);
    expect(
      shouldSubscribe({ ownerIdentity: "agent-1", ownerIsAgent: true, kind: "video", trackName: txA }, speakers),
    ).toBe(false);
  });

  it("備援時不訂閱譯音、改訂閱原聲", () => {
    const speakers = new Map([[A, listening("fallback")]]);
    expect(shouldSubscribe(agentAudio(txA), speakers)).toBe(false);
    expect(shouldSubscribe(humanAudio, speakers)).toBe(true);
  });
});

describe("translationChipFor（Z＝Live Translate 偵測到的原文語言）", () => {
  it.each([
    // Gemini 的 inputTranscription.languageCode 實際是 zh、en、ja 這種主要代碼。
    ["zh", "翻譯自中文"],
    ["en", "翻譯自英文"],
    ["ja", "翻譯自日文"],
    ["zh-Hant", "翻譯自中文"],
    ["pt-BR", "翻譯自葡萄牙文"],
    ["es-419", "翻譯自西班牙文"],
  ])("播 AI 譯音、偵測到 %j →「%s」", (detected, label) => {
    expect(translationChipFor("translation", detected)).toEqual({ state: "translating", label });
  });

  it.each([undefined, null, "", NATIVE_LANG, "ru"])(
    "播 AI 譯音、還沒偵測到或對不到名稱（%j）→「翻譯中」",
    (detected) => {
      expect(translationChipFor("translation", detected)).toEqual({
        state: "translating",
        label: "翻譯中",
      });
    },
  );

  it("備援 →「無法翻譯」", () => {
    expect(translationChipFor("fallback", "zh")).toEqual({ state: "unavailable", label: "無法翻譯" });
  });

  it.each(["original", "waiting", undefined] as const)("%s → 沒有標籤", (mode) => {
    expect(translationChipFor(mode, "zh")).toBeNull();
  });
});

describe("pickTranslatorAgent（階段 5：房間裡有兩個翻譯 Agent 時只聽一個）", () => {
  it("挑 identity 最小的（和 Agent 端一致：較大的會自己離開）", () => {
    const agents = [{ identity: "agent-AJ_zzz" }, { identity: "agent-AJ_aaa" }, { identity: "agent-AJ_mmm" }];
    expect(pickTranslatorAgent(agents)?.identity).toBe("agent-AJ_aaa");
  });

  it("只有一個或沒有", () => {
    expect(pickTranslatorAgent([{ identity: "agent-1" }])?.identity).toBe("agent-1");
    expect(pickTranslatorAgent([])).toBeUndefined();
  });
});
