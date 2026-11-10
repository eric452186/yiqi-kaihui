import { parseMediaPrefs, serializeMediaPrefs, type MediaPrefs } from "./mediaPrefs";
import { parsePreferredLang, type PreferredLang } from "./translationLanguages";

/**
 * 瀏覽器儲存（localStorage／sessionStorage）。所有 key 集中在這裡。
 * 讀寫都包在 try/catch：無痕模式或封鎖儲存空間時不能讓畫面壞掉。
 */

const KEYS = {
  /** localStorage：會前預覽輸入的名字（不登入，下次自動帶入）。 */
  displayName: "yiqi.displayName",
  /** localStorage：會前預覽的麥克風／鏡頭開關與三個裝置選擇（JSON，見 mediaPrefs.ts）。 */
  mediaPrefs: "yiqi.mediaPrefs",
  /** localStorage：語音翻譯面板「你偏好的語言」（lang 屬性值，下次進會議自動套用）。 */
  preferredLang: "yiqi.lang",
  /** sessionStorage：這個分頁發起過的會議（「我是發起人」）。 */
  host: (code: string) => `yiqi.host.${code}`,
  /** sessionStorage：「你的會議已準備就緒」已經顯示過。 */
  readyCardShown: (code: string) => `yiqi.readyCardShown.${code}`,
} as const;

function read(storage: "localStorage" | "sessionStorage", key: string): string | null {
  try {
    return window[storage].getItem(key);
  } catch {
    return null;
  }
}

function write(storage: "localStorage" | "sessionStorage", key: string, value: string): void {
  try {
    window[storage].setItem(key, value);
  } catch {
    // 儲存空間不能用時就不記；不影響開會。
  }
}

export function loadDisplayName(): string {
  return read("localStorage", KEYS.displayName) ?? "";
}

export function saveDisplayName(name: string): void {
  write("localStorage", KEYS.displayName, name);
}

/** localStorage 的原始字串（給 useSyncExternalStore 比對用，內容沒變就是同一個字串）。 */
export function loadMediaPrefsRaw(): string | null {
  return read("localStorage", KEYS.mediaPrefs);
}

export function loadMediaPrefs(): MediaPrefs {
  return parseMediaPrefs(loadMediaPrefsRaw());
}

export function saveMediaPrefs(prefs: MediaPrefs): void {
  write("localStorage", KEYS.mediaPrefs, serializeMediaPrefs(prefs));
}

/** 記住的「你偏好的語言」；沒有或壞掉時是原文（none）。 */
export function loadPreferredLang(): PreferredLang {
  return parsePreferredLang(read("localStorage", KEYS.preferredLang));
}

export function savePreferredLang(lang: PreferredLang): void {
  write("localStorage", KEYS.preferredLang, lang);
}

/** 按「發起會議」時呼叫：記下這個分頁是這場會議的發起人。 */
export function markAsHost(code: string): void {
  write("sessionStorage", KEYS.host(code), "1");
}

/** 發起人第一次進入會議室時回傳 true，並記下已顯示過。 */
export function takeReadyCardTurn(code: string): boolean {
  if (read("sessionStorage", KEYS.host(code)) !== "1") return false;
  if (read("sessionStorage", KEYS.readyCardShown(code)) === "1") return false;
  write("sessionStorage", KEYS.readyCardShown(code), "1");
  return true;
}
