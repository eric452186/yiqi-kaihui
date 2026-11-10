import { NATIVE_LANG } from "./config";
import { strings } from "./strings";

/**
 * 「你偏好的語言」可選的語言（CLAUDE.md「支援語言」，值＝Live Translate 的 BCP-47 代碼），
 * 陣列順序就是選單順序。
 *
 * 階段 1 只給新介面使用；範例的會議頁面仍用 languages.ts。
 * 階段 3 會把範例的語言清單換成這份，並讓 translator/ 兩邊一致。
 */
export const SUPPORTED_LANG_CODES = [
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
] as const;

export type SupportedLang = (typeof SUPPORTED_LANG_CODES)[number];

/** participant attributes 的 lang 值：「原文」（none）或一種支援語言。 */
export type PreferredLang = typeof NATIVE_LANG | SupportedLang;

const PREFERRED_LANGS: readonly PreferredLang[] = [NATIVE_LANG, ...SUPPORTED_LANG_CODES];

/** 選單選項：原文在最前面，接著是支援語言。 */
export const PREFERRED_LANG_OPTIONS: readonly { value: PreferredLang; label: string }[] =
  PREFERRED_LANGS.map((value) => ({ value, label: strings.languages[value] }));

/**
 * 字幕「原文語言」與講者標籤「翻譯自Z」要顯示的語言名稱。
 * 用語言代碼的第一段對照（zh-Hant、zh-TW → 中文；pt-BR、pt-PT → 葡萄牙文），
 * 對不到（或沒有代碼）時回傳 null，畫面上就只顯示名字或「翻譯中」。
 */
export function getSourceLanguageLabel(code: string | null | undefined): string | null {
  if (!code) return null;
  const primary = code.trim().toLowerCase().split(/[-_]/)[0];
  if (!primary || !Object.hasOwn(strings.sourceLanguages, primary)) return null;
  return strings.sourceLanguages[primary as keyof typeof strings.sourceLanguages];
}
