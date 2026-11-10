import Link from "next/link";
import { strings } from "@/lib/strings";

/** 原創 logo：兩個對話泡泡（一個文字、一個聲波），代表「翻譯對話」。 */
export function LogoMark({ size = 40, className = "" }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      aria-hidden="true"
      className={className}
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        d="M8 4h16a6 6 0 0 1 6 6v8a6 6 0 0 1-6 6H14.5l-5.2 4.6A.8.8 0 0 1 8 28v-4.1A6 6 0 0 1 2 18v-8a6 6 0 0 1 6-6Z"
        fill="#0b57d0"
      />
      <rect x="7.5" y="10" width="13" height="2.6" rx="1.3" fill="#fff" />
      <rect x="7.5" y="15.2" width="8.5" height="2.6" rx="1.3" fill="#fff" />
      <path
        d="M19 14h13a6 6 0 0 1 6 6v7a6 6 0 0 1-6 6v4.1a.8.8 0 0 1-1.3.6L25.5 33H19a6 6 0 0 1-6-6v-7a6 6 0 0 1 6-6Z"
        fill="#a8c7fa"
        stroke="#fff"
        strokeWidth="2"
      />
      <g fill="#0b57d0">
        <rect x="18.3" y="21" width="2.4" height="5" rx="1.2" />
        <rect x="22.3" y="19" width="2.4" height="9" rx="1.2" />
        <rect x="26.3" y="20.25" width="2.4" height="6.5" rx="1.2" />
        <rect x="30.3" y="21.75" width="2.4" height="3.5" rx="1.2" />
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
      className="focus-ring flex items-center gap-2 rounded-lg py-1 pr-2"
    >
      <LogoMark />
      <span className="text-[22px] leading-7 tracking-wide text-on-surface-variant">
        {strings.app.name}
      </span>
    </Link>
  );
}
