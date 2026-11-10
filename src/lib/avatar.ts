/**
 * 頭像：名字首字＋固定顏色（同一個人每次都是同一個顏色）。
 * 用在視訊格子（鏡頭關閉時）與字幕區。
 */

export const AVATAR_COLORS = [
  "#ab47bc", // 預設紫（docs/reference/README.md）
  "#5c6bc0",
  "#0288d1",
  "#00897b",
  "#7cb342",
  "#f4511e",
  "#d81b60",
  "#6d4c41",
] as const;

export function avatarColor(seed: string): string {
  let hash = 0;
  for (const char of seed) {
    hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
  }
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** 名字的第一個字（英文轉大寫）；空白名字回傳「?」。 */
export function avatarInitial(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "?";
  const first = graphemes.segment(trimmed)[Symbol.iterator]().next().value?.segment ?? "?";
  return first.toLocaleUpperCase();
}
