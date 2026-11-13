import Link from "next/link";
import { strings } from "@/lib/strings";

/**
 * 原創 logo：朱紅的印章，裡面是一對引號「」和聲波，代表「把說的話翻譯出來」。
 * 同一個圖形也用在 src/app/icon.svg 與 favicon.ico（改這裡時要一起改）。
 */
export function LogoMark({ size = 40, className = "" }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
      xmlns="http://www.w3.org/2000/svg"
    >
      <rect x="2" y="2" width="36" height="36" rx="9" className="fill-seal" />
      <g
        fill="none"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="stroke-on-seal"
      >
        <path d="M10 17.5V10h7.5" />
        <path d="M30 22.5V30h-7.5" />
      </g>
      <g className="fill-on-seal">
        <rect x="14.6" y="17" width="2.8" height="6" rx="1.4" />
        <rect x="18.6" y="13.5" width="2.8" height="13" rx="1.4" />
        <rect x="22.6" y="16" width="2.8" height="8" rx="1.4" />
      </g>
    </svg>
  );
}

/** 左上角的 logo＋產品名，點了回首頁。 */
export function Logo() {
  return (
    <Link
      href="/"
      aria-label={strings.app.home}
      className="focus-ring flex items-center gap-3 rounded-xl py-1 pr-2"
    >
      <LogoMark size={38} />
      <span className="font-display text-[22px] leading-7 font-black tracking-[0.06em] text-ink">
        {strings.app.name}
      </span>
    </Link>
  );
}
