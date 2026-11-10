/**
 * 會議代碼：小寫英文字母 3-4-3，例如 abc-defg-hij（CLAUDE.md「功能範圍」）。
 * 房間名稱＝會議代碼（階段 2 起用於 LiveKit）。
 */

const LETTERS = "abcdefghijklmnopqrstuvwxyz";
const CODE_PATTERN = /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/;
const COMPACT_PATTERN = /^[a-z]{10}$/;
const URL_SCHEME = /^[a-z][a-z\d+.-]*:\/\//i;

/** 回傳 0 到 max-1 的整數；預設用 crypto 產生，測試時可替換。 */
export type RandomInt = (max: number) => number;

function secureRandomInt(max: number): number {
  // 拒絕取樣，避免取餘數造成的分布偏差。
  const limit = Math.floor(0x1_0000_0000 / max) * max;
  const buffer = new Uint32Array(1);
  let value: number;
  do {
    crypto.getRandomValues(buffer);
    value = buffer[0];
  } while (value >= limit);
  return value % max;
}

export function generateMeetingCode(randomInt: RandomInt = secureRandomInt): string {
  const pick = (length: number) =>
    Array.from({ length }, () => LETTERS[randomInt(LETTERS.length)]).join("");
  return `${pick(3)}-${pick(4)}-${pick(3)}`;
}

export function isValidMeetingCode(value: string): boolean {
  return CODE_PATTERN.test(value);
}

/**
 * 把首頁欄位的輸入轉成會議代碼；無法辨識時回傳 null。
 * 接受：abc-defg-hij、大寫、不含連字號的 10 個字母、完整連結
 * （例如 http://localhost:3000/abc-defg-hij?x=1 或省略 https:// 的連結）。
 */
export function parseMeetingInput(input: string): string | null {
  let value = input.trim();
  if (!value) return null;

  if (value.includes("/")) {
    try {
      const url = new URL(URL_SCHEME.test(value) ? value : `https://${value}`);
      const segments = url.pathname.split("/").filter(Boolean);
      value = segments.at(-1) ?? "";
    } catch {
      return null;
    }
  }

  value = value.toLowerCase().replace(/\s+/g, "");
  if (COMPACT_PATTERN.test(value)) {
    value = `${value.slice(0, 3)}-${value.slice(3, 7)}-${value.slice(7)}`;
  }
  return isValidMeetingCode(value) ? value : null;
}
