import { NATIVE_LANG } from "./config";
import { strings } from "./strings";
import {
  SUPPORTED_LANG_CODES,
  getSourceLanguageLabel,
  type PreferredLang,
} from "./translationLanguages";

/**
 * 聽音規則（CLAUDE.md「語言規則」）：每位遠端講者，我聽原聲、聽 AI 譯音，還是改播原聲（備援）。
 * 這裡都是純函式；useTranslationRouting 依結果訂閱／取消訂閱 LiveKit 音軌（沒訂閱就不會播放）。
 */

/** 翻譯 Agent 發布的譯音音軌名稱開頭：tx:<講者 identity>:<語言>（translator/src/session.py）。 */
export const TRANSLATION_TRACK_PREFIX = "tx:";

/** 備援：該翻譯的講者麥克風開著、卻沒有譯音音軌，最多等幾毫秒（CLAUDE.md：5 秒）。 */
export const FALLBACK_WAIT_MS = 5_000;

export function translationTrackName(speakerIdentity: string, lang: string): string {
  return `${TRANSLATION_TRACK_PREFIX}${speakerIdentity}:${lang}`;
}

/** 解析譯音音軌名稱（範例的寫法）；不是譯音音軌時回傳 null。 */
export function parseTranslationTrackName(
  name: string,
): { speakerIdentity: string; targetLang: string } | null {
  if (!name.startsWith(TRANSLATION_TRACK_PREFIX)) return null;
  const parts = name.slice(TRANSLATION_TRACK_PREFIX.length).split(":");
  if (parts.length < 2) return null;
  // identity 理論上可能有冒號：最後一段是語言，其餘接回去。
  const targetLang = parts.pop()!;
  const speakerIdentity = parts.join(":");
  if (!speakerIdentity || !targetLang) return null;
  return { speakerIdentity, targetLang };
}

/**
 * 我需不需要聽這位講者的 AI 譯音：我選了語言，而且講者的 lang 和我不同。
 * 講者還沒設定或不認得的 lang 都當成原文（CLAUDE.md：預設 none）。
 */
export function needsTranslation(myLang: PreferredLang, speakerLang: string | undefined): boolean {
  return myLang !== NATIVE_LANG && speakerLang !== myLang;
}

/**
 * 我聽某位講者的方式：
 * - original：聽原聲（我選原文，或講者和我同語言）。
 * - translation：只播 AI 譯音 tx:<講者>:<我的語言>，不訂閱原聲（背景不留原音）。
 * - waiting：需要翻譯但還沒有譯音音軌，先什麼都不播；講者麥克風開著滿 5 秒仍沒有 → fallback。
 * - fallback：翻譯 Agent 不在房間，或講者麥克風開著 5 秒仍沒有譯音音軌 → 改播原聲、格子顯示
 *   「無法翻譯」，直到譯音音軌出現才切回 translation。
 *
 * 計時看的是「講者的麥克風開著」，不是「講者正在說話」（2026-11-11 使用者親自驗收後改）：
 * LiveKit 伺服器只把「誰在說話」告訴有訂閱那個人任何一條影音的人；等譯音的人不訂閱講者的原聲，
 * 講者又關著鏡頭時就完全收不到，以前會一直等下去（沒聲音、也沒有「無法翻譯」）。
 */
export type ListenMode = "original" | "translation" | "waiting" | "fallback";

export interface RemoteSpeaker {
  identity: string;
  /** participant attributes 的 lang（可能還沒設定）。 */
  lang: string | undefined;
  /** 麥克風開著（有發布、沒靜音）。沒訂閱他的原聲也知道（參與者資料）。 */
  micOn: boolean;
}

export interface ListeningInput {
  myLang: PreferredLang;
  /** 遠端的人（不含翻譯 Agent，也不含我自己：自己說的話永遠不播）。 */
  speakers: readonly RemoteSpeaker[];
  /** 房間裡有沒有翻譯 Agent。 */
  agentPresent: boolean;
  /** 翻譯 Agent 已發布的譯音音軌名稱。 */
  translationTracks: ReadonlySet<string>;
  /** 上一次算出來的計時：等某條譯音音軌從什麼時候開始（毫秒；key＝譯音音軌名稱）。 */
  waitStartedAt: ReadonlyMap<string, number>;
  now: number;
}

export interface SpeakerListening {
  mode: ListenMode;
  /** mode＝translation 時播放的譯音音軌名稱，其他時候是 null。 */
  trackName: string | null;
}

export interface ListeningPlan {
  /** key＝講者 identity。 */
  speakers: Map<string, SpeakerListening>;
  /** 下一次計算要帶入的計時（key＝等待中的譯音音軌名稱，所以換語言時自然重新計時）。 */
  waitStartedAt: Map<string, number>;
  /** 有講者正在等譯音、還沒滿 5 秒時，這個時間要再算一次；不用時是 null。 */
  nextCheckAt: number | null;
}

export function planListening(input: ListeningInput): ListeningPlan {
  const { myLang, agentPresent, translationTracks, now } = input;
  const speakers = new Map<string, SpeakerListening>();
  const waitStartedAt = new Map<string, number>();
  let nextCheckAt: number | null = null;

  for (const speaker of input.speakers) {
    if (!needsTranslation(myLang, speaker.lang)) {
      speakers.set(speaker.identity, { mode: "original", trackName: null });
      continue;
    }

    const trackName = translationTrackName(speaker.identity, myLang);
    if (agentPresent && translationTracks.has(trackName)) {
      speakers.set(speaker.identity, { mode: "translation", trackName });
      continue;
    }

    // 需要翻譯，但沒有譯音音軌。
    let startedAt = input.waitStartedAt.get(trackName);
    if (!agentPresent) {
      // Agent 不在房間：立刻備援。記成「已經等滿」，Agent 回來但譯音還沒出現前也維持備援
      // （不會從原聲突然變成沒聲音）。
      startedAt = Math.min(startedAt ?? Number.POSITIVE_INFINITY, now - FALLBACK_WAIT_MS);
    } else if (startedAt === undefined) {
      // 講者的麥克風開著就開始計時（譯音從沒出現、或 Agent 剛撤下都一樣）；麥克風關著時
      // Agent 本來就不翻譯（靜音 10 秒後會關掉那條譯音），不計時、不顯示「無法翻譯」。
      if (speaker.micOn) startedAt = now;
    } else if (!speaker.micOn && now < startedAt + FALLBACK_WAIT_MS) {
      // 還沒等滿 5 秒講者就關了麥克風：這次不算，重新打開時重新計時。
      // （已經等滿、正在備援的不取消：翻譯還沒恢復前，講者再開麥克風馬上就有原聲。）
      startedAt = undefined;
    }

    if (startedAt === undefined) {
      speakers.set(speaker.identity, { mode: "waiting", trackName: null });
      continue;
    }
    waitStartedAt.set(trackName, startedAt);
    const deadline = startedAt + FALLBACK_WAIT_MS;
    if (now >= deadline) {
      speakers.set(speaker.identity, { mode: "fallback", trackName: null });
    } else {
      speakers.set(speaker.identity, { mode: "waiting", trackName: null });
      nextCheckAt = nextCheckAt === null ? deadline : Math.min(nextCheckAt, deadline);
    }
  }

  return { speakers, waitStartedAt, nextCheckAt };
}

/**
 * 房間裡同時有兩個翻譯 Agent 時（例如兩個人同時請伺服器叫回 Agent），只聽 identity 最小的那個：
 * 和 Agent 端的規則一樣（identity 較大的會自己離開，translator/src/router.py），不會聽到兩份譯音。
 */
export function pickTranslatorAgent<T extends { identity: string }>(agents: readonly T[]): T | undefined {
  let chosen: T | undefined;
  for (const agent of agents) {
    if (chosen === undefined || agent.identity < chosen.identity) chosen = agent;
  }
  return chosen;
}

export interface RemotePublication {
  /** 發布這條音軌的參與者。 */
  ownerIdentity: string;
  ownerIsAgent: boolean;
  kind: "audio" | "video";
  trackName: string;
}

/** 這條遠端音軌要不要訂閱（沒訂閱就不會播放，也不佔頻寬）。 */
export function shouldSubscribe(
  publication: RemotePublication,
  speakers: ReadonlyMap<string, SpeakerListening>,
): boolean {
  if (publication.ownerIsAgent) {
    // 翻譯 Agent：只訂閱我正在聽的那一條譯音；別的語言、我自己說話的譯音都不訂閱。
    if (publication.kind !== "audio") return false;
    const parsed = parseTranslationTrackName(publication.trackName);
    if (!parsed) return false;
    const listening = speakers.get(parsed.speakerIdentity);
    return listening?.mode === "translation" && listening.trackName === publication.trackName;
  }
  // 人：鏡頭畫面一律訂閱；聲音（原聲）只在聽原聲或備援時訂閱。
  if (publication.kind === "video") return true;
  const mode = speakers.get(publication.ownerIdentity)?.mode;
  return mode === "original" || mode === "fallback";
}

export interface TranslationChipState {
  state: "translating" | "unavailable";
  label: string;
}

/**
 * 「翻譯自Z」的 Z（CLAUDE.md「語言規則」，2026-11-11 與使用者確認）：講者自己選了語言就用它；
 * 講者選原文（或還沒設定）時才用 Live Translate 偵測到的語言（字幕的 source_lang，翻譯 Agent
 * 用同一條規則，translator/src/source_language.py）。
 * 原本只看偵測結果，但使用者實測 Gemini 常把他的中文判成越南文或英文，而且每條翻譯判斷不同。
 */
export function translationSourceLang(
  speakerLang: string | undefined,
  detectedLang: string | null | undefined,
): string | null {
  if (speakerLang && (SUPPORTED_LANG_CODES as readonly string[]).includes(speakerLang)) {
    return speakerLang;
  }
  return detectedLang || null;
}

/**
 * 講者格子右上的膠囊標籤：正在播他的 AI 譯音時「翻譯自Z」（不知道 Z 時「翻譯中」），備援時「無法翻譯」。
 * sourceLang＝translationSourceLang() 的結果（例如 zh-Hant、zh → 中文）：講者選原文又還沒偵測到，
 * 或語言不在對照表裡時顯示「翻譯中」。
 */
export function translationChipFor(
  mode: ListenMode | undefined,
  sourceLang: string | null | undefined,
): TranslationChipState | null {
  if (mode === "fallback") {
    return { state: "unavailable", label: strings.room.translationUnavailable };
  }
  if (mode !== "translation") return null;
  const source = getSourceLanguageLabel(sourceLang);
  return {
    state: "translating",
    label: source ? strings.room.translatedFrom(source) : strings.room.translating,
  };
}
