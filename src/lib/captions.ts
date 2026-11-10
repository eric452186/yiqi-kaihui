import { NATIVE_LANG } from "./config";
import type { ListenMode } from "./listening";
import { strings } from "./strings";
import { getSourceLanguageLabel, type PreferredLang } from "./translationLanguages";

/**
 * 翻譯字幕（CLAUDE.md「語言規則」、介面規格「字幕區」）。
 * 翻譯 Agent 把每段 Gemini 譯文用 lk.translation 文字串流送出（translator/src/session.py）：
 * 一則訊息＝一小段譯文，attributes 有 target_lang、source_identity、final，以及偵測到的
 * 原文語言 source_lang。一句話結束（句號、問號、驚嘆號，或講者停頓）時那則訊息的 final＝"true"
 * （translator/src/captions.py）。
 * 這裡都是純函式：解析訊息、決定要不要顯示、把訊息接成字幕段落；useTranslatedCaptions 負責收訊息。
 */

/** 翻譯 Agent 送字幕用的文字串流 topic（沿用範例）。 */
export const CAPTION_TOPIC = "lk.translation";

/** 字幕區最多顯示最近幾段。 */
export const MAX_CAPTION_SEGMENTS = 3;

/** 一則字幕訊息：一小段譯文，或「這句話結束了」的標記（final、沒有文字）。 */
export interface CaptionChunk {
  /** 講者 identity（attributes 的 source_identity；沒有時用送出者）。 */
  speakerIdentity: string;
  /** 譯文的語言（target_lang）。 */
  targetLang: string;
  /** Live Translate 偵測到的講者原文語言（source_lang，例如 zh、en、ja）；還沒偵測到時是 null。 */
  sourceLang: string | null;
  /** 這句話結束了：同一位講者的下一則字幕換新一段。 */
  final: boolean;
  /** 譯文原樣（Gemini 的英文片段前面自帶空格，中文、日文不加空格）。 */
  text: string;
}

/** 解析一則 lk.translation 訊息；缺少譯文語言或講者時回傳 null（不顯示）。 */
export function parseCaptionChunk(
  attributes: Readonly<Record<string, string>> | undefined,
  senderIdentity: string,
  text: string,
): CaptionChunk | null {
  const targetLang = attributes?.target_lang?.trim();
  const speakerIdentity = attributes?.source_identity?.trim() || senderIdentity;
  if (!targetLang || !speakerIdentity) return null;
  return {
    speakerIdentity,
    targetLang,
    sourceLang: attributes?.source_lang?.trim() || null,
    final: attributes?.final === "true",
    text,
  };
}

/**
 * 字幕是不是翻譯 Agent 送的：送出者是 Agent，或送出者就是講者本人（Agent 用 sender_identity
 * 代講者送出，瀏覽器收到時送出者就是講者，2026-11-10 實測）。送出者既不是 Agent、也不是講者
 * 本人的字幕不顯示，避免有人用別人的名義送字幕。
 */
export function isTrustedCaptionSender(
  chunk: CaptionChunk,
  sender: { identity: string; isAgent: boolean },
): boolean {
  return sender.isAgent || sender.identity === chunk.speakerIdentity;
}

export interface CaptionFilter {
  myLang: PreferredLang;
  myIdentity: string;
  /** 我聽每位遠端講者的方式（聽音規則，key＝identity）。 */
  listening: ReadonlyMap<string, ListenMode>;
}

/**
 * 我要不要看到這則字幕（CLAUDE.md「語言規則」：字幕只跟著 AI 譯音出現）：
 * - 我選原文 → 沒有字幕；
 * - 只顯示 target_lang＝我的語言的字幕；
 * - 自己說的話不顯示；
 * - 只在我正在聽這位講者的 AI 譯音時顯示：同語言（聽原聲）、備援改播原聲、還在等譯音時都沒有字幕
 *   （例如講者剛改成和我同語言，Agent 那條翻譯還會多開 10 秒，那段時間的字幕也不顯示）。
 */
export function shouldShowCaption(chunk: CaptionChunk, filter: CaptionFilter): boolean {
  if (filter.myLang === NATIVE_LANG) return false;
  if (chunk.targetLang !== filter.myLang) return false;
  if (chunk.speakerIdentity === filter.myIdentity) return false;
  return filter.listening.get(chunk.speakerIdentity) === "translation";
}

/** 字幕區的一段：一位講者的一句話。 */
export interface CaptionSegment {
  /** 這段第一則訊息的串流 id。 */
  id: string;
  speakerIdentity: string;
  /** 名字列顯示的名字（這段開始時講者的名字）。 */
  speakerName: string;
  /**
   * 這段的原文語言：段落裡第一個帶 source_lang 的訊息（之後不再變，名字列不會跳動；
   * 講者換說別的語言時，下一句就是新的一段）。
   */
  sourceLang: string | null;
  text: string;
  /** 這句話結束了：同一位講者的下一則字幕換新一段。 */
  final: boolean;
}

/** 有字母或數字（任何語言），不是只有空白或標點。 */
const HAS_WORDS = /[\p{L}\p{N}]/u;

/**
 * 把一則字幕接進字幕段落（CLAUDE.md：同一句分段到達時接在同一行，final 後換新一段；最多最近 3 段）：
 * - 這位講者有還沒結束的段落 → 文字原樣接在後面；
 * - 沒有 → 開新的一段放在最後（開頭的空白去掉；只有空白或標點、或沒有文字的結束標記就不開）；
 * - final → 這段結束；
 * - 超過 3 段 → 丟掉最舊的。
 * 不修改傳入的陣列；沒有變化時回傳原本的陣列。
 */
export function appendCaption(
  segments: readonly CaptionSegment[],
  chunk: CaptionChunk,
  meta: { id: string; speakerName: string },
  max: number = MAX_CAPTION_SEGMENTS,
): readonly CaptionSegment[] {
  if (!chunk.text && !chunk.final) return segments;

  const openIndex = segments.findIndex(
    (segment) => !segment.final && segment.speakerIdentity === chunk.speakerIdentity,
  );
  if (openIndex >= 0) {
    const open = segments[openIndex];
    const next = [...segments];
    next[openIndex] = {
      ...open,
      text: open.text + chunk.text,
      sourceLang: open.sourceLang ?? chunk.sourceLang,
      final: chunk.final,
    };
    return next;
  }

  const text = chunk.text.trimStart();
  if (!HAS_WORDS.test(text)) return segments;
  const segment: CaptionSegment = {
    id: meta.id,
    speakerIdentity: chunk.speakerIdentity,
    speakerName: meta.speakerName,
    sourceLang: chunk.sourceLang,
    text,
    final: chunk.final,
  };
  return [...segments, segment].slice(-max);
}

/**
 * 不再聽某位講者的 AI 譯音時（他改成和我同語言、備援、離開會議…），他還沒結束的那段就此結束，
 * 之後再有他的字幕會換新一段。沒有變化時回傳原本的陣列。
 */
export function finishSegmentsNotTranslating(
  segments: readonly CaptionSegment[],
  listening: ReadonlyMap<string, ListenMode>,
): readonly CaptionSegment[] {
  const stillOpen = (segment: CaptionSegment) =>
    !segment.final && listening.get(segment.speakerIdentity) === "translation";
  if (segments.every((segment) => segment.final || stillOpen(segment))) return segments;
  return segments.map((segment) =>
    segment.final || stillOpen(segment) ? segment : { ...segment, final: true },
  );
}

/**
 * 字幕的名字列：「名字（原文語言：中文）」；還沒偵測到原文語言，或語言不在對照表裡時只顯示名字
 * （CLAUDE.md「支援語言」：用語言代碼的第一段對照，zh → 中文、pt-PT → 葡萄牙文）。
 */
export function captionSpeakerLabel(name: string, sourceLang: string | null): string {
  const source = getSourceLanguageLabel(sourceLang);
  return source ? strings.captions.speakerWithSource(name, source) : name;
}

/**
 * 講者標籤「翻譯自Z」用：記下每位講者最近一次偵測到的原文語言（講者換說別的語言時跟著變）。
 * 沒有變化時回傳原本的 Map。
 */
export function rememberSourceLang(
  sourceLangs: ReadonlyMap<string, string>,
  chunk: CaptionChunk,
): ReadonlyMap<string, string> {
  if (!chunk.sourceLang || sourceLangs.get(chunk.speakerIdentity) === chunk.sourceLang) {
    return sourceLangs;
  }
  return new Map(sourceLangs).set(chunk.speakerIdentity, chunk.sourceLang);
}
