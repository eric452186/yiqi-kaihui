/**
 * Material Symbols Outlined 圖示（Google Fonts 圖示字型，只下載列在 ICON_NAMES 的圖示）。
 * 要用新圖示：把名稱加進 ICON_NAMES（網址會自動排序產生），沒列的名稱 TypeScript 會報錯。
 * 圖示名稱查詢：https://fonts.google.com/icons
 */

const ICON_NAMES = [
  "arrow_drop_down",
  "call_end",
  "close",
  "content_copy",
  "error",
  "headphones",
  "hearing",
  "info",
  "keyboard",
  "mic",
  "mic_off",
  "translate",
  "video_call",
  "videocam",
  "videocam_off",
  "volume_up",
] as const;

export type IconName = (typeof ICON_NAMES)[number];

export const ICON_FONT_URL =
  "https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@20..48,100..700,0..1,-50..200" +
  `&icon_names=${[...ICON_NAMES].sort().join(",")}&display=block`;

export function Icon({
  name,
  size = 24,
  filled = false,
  className = "",
}: {
  name: IconName;
  size?: number;
  filled?: boolean;
  className?: string;
}) {
  const opticalSize = Math.min(48, Math.max(20, size));
  return (
    <span
      aria-hidden="true"
      className={`material-symbols-outlined inline-block shrink-0 overflow-hidden leading-none select-none ${className}`}
      style={{
        fontSize: size,
        width: size,
        height: size,
        fontVariationSettings: `'FILL' ${filled ? 1 : 0}, 'wght' 400, 'GRAD' 0, 'opsz' ${opticalSize}`,
      }}
    >
      {name}
    </span>
  );
}
