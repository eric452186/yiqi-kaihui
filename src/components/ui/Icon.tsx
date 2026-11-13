import { useId, type ReactNode } from "react";

/**
 * 介面圖示：自己畫的線條圖示（24×24、圓頭線條），直接寫在頁面裡的 SVG，不載入任何圖示字型。
 * 要用新圖示：在 SHAPES 加一個名稱與圖形；沒列的名稱 TypeScript 會報錯。
 * 「關閉中」的圖示（mic-off、camera-off）＝原本的圖示加一條斜線，斜線兩側留空隙。
 */
const SHAPES = {
  mic: (
    <>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7" />
    </>
  ),
  camera: (
    <>
      <rect x="2.5" y="6.5" width="13" height="11" rx="2.5" />
      <path d="M15.5 10.6l5-3.1v9l-5-3.1" />
    </>
  ),
  /** 喇叭 */
  speaker: (
    <>
      <path d="M3.5 9.8h3.6L12 5.6v12.8l-4.9-4.2H3.5z" />
      <path d="M15.4 9.2a4 4 0 0 1 0 5.6M18 6.6a7.6 7.6 0 0 1 0 10.8" />
    </>
  ),
  /** 語音翻譯：對話框裡兩個方向相反的箭頭 */
  translate: (
    <>
      <path d="M5 4.5h14A2.5 2.5 0 0 1 21.5 7v8a2.5 2.5 0 0 1-2.5 2.5h-6.3L8.5 21v-3.5H5A2.5 2.5 0 0 1 2.5 15V7A2.5 2.5 0 0 1 5 4.5z" />
      <path d="M8 9.2h7.6M13.6 7.2l2 2-2 2M16 12.9H8.4M10.4 10.9l-2 2 2 2" />
    </>
  ),
  /** 退出通話：走出門口 */
  leave: (
    <>
      <path d="M10 4.5H6.5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2H10" />
      <path d="M15.5 8l4 4-4 4M19.5 12H9.5" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v5.5M12 7.8v.01" />
    </>
  ),
  /** 鏡頭／麥克風有問題 */
  alert: (
    <>
      <path d="M12 4.2l8.6 14.9H3.4z" />
      <path d="M12 10v4.2M12 16.9v.01" />
    </>
  ),
  close: <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />,
  copy: (
    <>
      <rect x="8.5" y="8.5" width="12" height="12" rx="2.5" />
      <path d="M15.5 8.5V6A2.5 2.5 0 0 0 13 3.5H6A2.5 2.5 0 0 0 3.5 6v7A2.5 2.5 0 0 0 6 15.5h2.5" />
    </>
  ),
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  headphones: (
    <>
      <path d="M4.5 14.5V12a7.5 7.5 0 0 1 15 0v2.5" />
      <rect x="3" y="13.5" width="4.5" height="7" rx="2" />
      <rect x="16.5" y="13.5" width="4.5" height="7" rx="2" />
    </>
  ),
  /** 你偏好的語言 */
  globe: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M3.5 12h17M12 3.5c2.6 2.4 3.9 5.2 3.9 8.5s-1.3 6.1-3.9 8.5c-2.6-2.4-3.9-5.2-3.9-8.5s1.3-6.1 3.9-8.5z" />
    </>
  ),
  /** 會議代碼或連結 */
  link: (
    <path d="M10.2 13.8a4 4 0 0 0 5.6 0l3-3a4 4 0 0 0-5.6-5.6l-1.4 1.4M13.8 10.2a4 4 0 0 0-5.6 0l-3 3a4 4 0 0 0 5.6 5.6l1.4-1.4" />
  ),
  "arrow-right": <path d="M4.5 12h15M13.5 6l6 6-6 6" />,
  "chevron-down": <path d="M6.5 9.5l5.5 5.5 5.5-5.5" />,
} satisfies Record<string, ReactNode>;

/** 「關閉中」的圖示 → 它原本的圖示。 */
const SLASHED = {
  "mic-off": "mic",
  "camera-off": "camera",
} as const satisfies Record<string, keyof typeof SHAPES>;

const SLASH = "M3.5 3.5l17 17";

export type IconName = keyof typeof SHAPES | keyof typeof SLASHED;

function isSlashed(name: IconName): name is keyof typeof SLASHED {
  return name in SLASHED;
}

export function Icon({
  name,
  size = 24,
  className = "",
}: {
  name: IconName;
  size?: number;
  className?: string;
}) {
  // 斜線圖示用遮罩在斜線兩側留空隙；每個圖示要有自己的遮罩名稱。
  const maskId = useId();
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={size < 20 ? 2 : 1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 ${className}`}
    >
      {isSlashed(name) ? (
        <>
          <mask id={maskId} maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">
            <rect width="24" height="24" fill="#fff" stroke="none" />
            <path d={SLASH} stroke="#000" strokeWidth="5.5" />
          </mask>
          <g mask={`url(#${maskId})`}>{SHAPES[SLASHED[name]]}</g>
          <path d={SLASH} />
        </>
      ) : (
        SHAPES[name]
      )}
    </svg>
  );
}
