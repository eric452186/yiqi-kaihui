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
  translationSourceLang,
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

/** 一位遠端講者；micOn＝麥克風開著（預設關著）。 */
function speaker(identity: string, lang: string | undefined, micOn = false): RemoteSpeaker {
  return { identity, lang, micOn };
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

describe("planListening：備援（看講者的麥克風，不看「正在說話」）", () => {
  const txA = translationTrackName(A, "ja");

  it("翻譯 Agent 不在房間：立刻改播原聲（講者麥克風關著也一樣）", () => {
    for (const micOn of [true, false]) {
      const result = plan({ speakers: [speaker(A, "zh-Hant", micOn)], agentPresent: false });
      expect(modeOf(result)).toBe("fallback");
      expect(result.nextCheckAt).toBeNull();
    }
  });

  it("Agent 在、還沒有譯音、講者麥克風關著：先不播、不計時", () => {
    const result = plan({ speakers: [speaker(A, "zh-Hant", false)] });
    expect(result.speakers.get(A)).toEqual({ mode: "waiting", trackName: null });
    expect(result.waitStartedAt.size).toBe(0);
    expect(result.nextCheckAt).toBeNull();
  });

  it("講者麥克風開著就開始計時（不必等他開口）：未滿 5 秒先不播，滿 5 秒改播原聲", () => {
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

  it("譯音從沒出現過（講者開麥克風時翻譯就已經出不來）：開麥克風 5 秒後備援", () => {
    // 使用者 2026-11-11 重測：講者靜音時翻譯已關掉，金鑰改錯後才開麥克風，譯音一次都沒出現；
    // 講者關著鏡頭，LiveKit 不會告訴聽者他在說話。以前會一直等（沒聲音、沒有「無法翻譯」）。
    const muted = plan({ speakers: [speaker(A, "zh-Hant", false)] });
    expect(muted.waitStartedAt.size).toBe(0);
    const unmuted = plan({
      speakers: [speaker(A, "zh-Hant", true)],
      waitStartedAt: muted.waitStartedAt,
      now: T0 + 20_000,
    });
    expect(modeOf(unmuted)).toBe("waiting");
    expect(unmuted.nextCheckAt).toBe(T0 + 20_000 + FALLBACK_WAIT_MS);
    const later = plan({
      speakers: [speaker(A, "zh-Hant", true)],
      waitStartedAt: unmuted.waitStartedAt,
      now: T0 + 20_000 + FALLBACK_WAIT_MS,
    });
    expect(modeOf(later)).toBe("fallback");
  });

  it("Agent 撤下我正在聽的譯音、講者麥克風開著：從那一刻開始計時", () => {
    const translating = plan({
      speakers: [speaker(A, "zh-Hant", true)],
      translationTracks: new Set([txA]),
    });
    expect(modeOf(translating)).toBe("translation");
    expect(translating.waitStartedAt.size).toBe(0);
    const withdrawn = plan({
      speakers: [speaker(A, "zh-Hant", true)],
      waitStartedAt: translating.waitStartedAt,
      now: T0 + 60_000,
    });
    expect(modeOf(withdrawn)).toBe("waiting");
    expect(withdrawn.waitStartedAt.get(txA)).toBe(T0 + 60_000);
    const timedOut = plan({
      speakers: [speaker(A, "zh-Hant", true)],
      waitStartedAt: withdrawn.waitStartedAt,
      now: T0 + 60_000 + FALLBACK_WAIT_MS,
    });
    expect(modeOf(timedOut)).toBe("fallback");
  });

  it("講者靜音後 Agent 關掉的譯音：不計時（不會冒出「無法翻譯」）", () => {
    const result = plan({ speakers: [speaker(A, "zh-Hant", false)], now: T0 + 60_000 });
    expect(modeOf(result)).toBe("waiting");
    expect(result.waitStartedAt.size).toBe(0);
    expect(result.nextCheckAt).toBeNull();
  });

  it("還沒等滿 5 秒講者就關麥克風：取消計時，再打開時重新計時", () => {
    const started = plan({ speakers: [speaker(A, "zh-Hant", true)] });
    const muted = plan({
      speakers: [speaker(A, "zh-Hant", false)],
      waitStartedAt: started.waitStartedAt,
      now: T0 + 3_000,
    });
    expect(modeOf(muted)).toBe("waiting");
    expect(muted.waitStartedAt.size).toBe(0);
    expect(muted.nextCheckAt).toBeNull();
    // 過了原本的 5 秒也不會變成備援。
    const stillMuted = plan({
      speakers: [speaker(A, "zh-Hant", false)],
      waitStartedAt: muted.waitStartedAt,
      now: T0 + FALLBACK_WAIT_MS + 1_000,
    });
    expect(modeOf(stillMuted)).toBe("waiting");
    const unmuted = plan({
      speakers: [speaker(A, "zh-Hant", true)],
      waitStartedAt: stillMuted.waitStartedAt,
      now: T0 + 30_000,
    });
    expect(unmuted.waitStartedAt.get(txA)).toBe(T0 + 30_000);
  });

  it("已經備援後講者關麥克風再打開：維持備援（翻譯還沒恢復，不必再等 5 秒）", () => {
    const fallback = plan({
      speakers: [speaker(A, "zh-Hant", true)],
      waitStartedAt: new Map([[txA, T0 - FALLBACK_WAIT_MS]]),
    });
    expect(modeOf(fallback)).toBe("fallback");
    const muted = plan({
      speakers: [speaker(A, "zh-Hant", false)],
      waitStartedAt: fallback.waitStartedAt,
      now: T0 + 10_000,
    });
    expect(modeOf(muted)).toBe("fallback");
    const unmuted = plan({
      speakers: [speaker(A, "zh-Hant", true)],
      waitStartedAt: muted.waitStartedAt,
      now: T0 + 40_000,
    });
    expect(modeOf(unmuted)).toBe("fallback");
    expect(unmuted.nextCheckAt).toBeNull();
  });

  it("備援會維持到譯音音軌出現，出現後自動切回 AI 譯音", () => {
    const fallback = plan({
      speakers: [speaker(A, "zh-Hant", true)],
      waitStartedAt: new Map([[txA, T0 - FALLBACK_WAIT_MS]]),
    });
    expect(modeOf(fallback)).toBe("fallback");
    const stillFallback = plan({
      speakers: [speaker(A, "zh-Hant", true)],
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
      speakers: [speaker(A, "zh-Hant", true)],
      waitStartedAt: new Map([[txA, T0 - FALLBACK_WAIT_MS]]),
    });
    expect(modeOf(fallbackJa)).toBe("fallback");
    const switchedToKo = plan({
      myLang: "ko",
      speakers: [speaker(A, "zh-Hant", true)],
      waitStartedAt: fallbackJa.waitStartedAt,
    });
    expect(modeOf(switchedToKo)).toBe("waiting");
    expect([...switchedToKo.waitStartedAt.keys()]).toEqual([translationTrackName(A, "ko")]);
    expect(switchedToKo.nextCheckAt).toBe(T0 + FALLBACK_WAIT_MS);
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

describe("translationSourceLang（Z＝講者自己選的語言；選原文才用偵測）", () => {
  it("講者選了語言：就是它，不管偵測到什麼", () => {
    // 使用者實測：講者選繁體中文、說中文，Gemini 卻偵測成越南文或英文。
    expect(translationSourceLang("zh-Hant", "vi")).toBe("zh-Hant");
    expect(translationSourceLang("zh-Hant", null)).toBe("zh-Hant");
    expect(translationSourceLang("en", "zh")).toBe("en");
    expect(translationSourceLang("pt-BR", undefined)).toBe("pt-BR");
  });

  it.each([NATIVE_LANG, undefined, "", "xx"])("講者選原文、沒設定或不認得（%j）：用偵測到的語言", (lang) => {
    expect(translationSourceLang(lang, "zh")).toBe("zh");
    expect(translationSourceLang(lang, null)).toBeNull();
    expect(translationSourceLang(lang, undefined)).toBeNull();
    expect(translationSourceLang(lang, "")).toBeNull();
  });

  it("接到標籤：講者選繁體中文 →「翻譯自中文」，還沒有任何字幕也一樣", () => {
    expect(translationChipFor("translation", translationSourceLang("zh-Hant", undefined))).toEqual({
      state: "translating",
      label: "翻譯自中文",
    });
    expect(translationChipFor("translation", translationSourceLang(NATIVE_LANG, undefined))).toEqual({
      state: "translating",
      label: "翻譯中",
    });
  });
});

describe("translationChipFor（Z＝translationSourceLang 的結果）", () => {
  it.each([
    // Gemini 的 inputTranscription.languageCode 實際是 zh、en、ja 這種主要代碼。
    ["zh", "翻譯自中文"],
    ["en", "翻譯自英文"],
    ["ja", "翻譯自日文"],
    ["zh-Hant", "翻譯自中文"],
    ["pt-BR", "翻譯自葡萄牙文"],
    ["es-419", "翻譯自西班牙文"],
  ])("播 AI 譯音、Z＝%j →「%s」", (detected, label) => {
    expect(translationChipFor("translation", detected)).toEqual({ state: "translating", label });
  });

  it.each([undefined, null, "", NATIVE_LANG, "ru"])(
    "播 AI 譯音、不知道 Z 或對不到名稱（%j）→「翻譯中」",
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
