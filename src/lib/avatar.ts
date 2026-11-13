/**
 * 頭像：名字首字＋固定顏色（同一個人每次都是同一個顏色）。
 * 用在視訊格子（鏡頭關閉時）與字幕區。
 */

// 「墨紙」風格的頭像色盤（2026-11-14）：偏暖、偏沉的顏色，放在深色會議室裡不刺眼。
export const AVATAR_COLORS = [
  "#c8553d", // 柿
  "#b07d2b", // 琥珀
  "#5d7a3a", // 橄欖
  "#2f7d6b", // 松綠
  "#2c6e91", // 靛青
  "#5a5fb0", // 藤紫
  "#9a4f8c", // 梅紫
  "#7a5a44", // 茶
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
