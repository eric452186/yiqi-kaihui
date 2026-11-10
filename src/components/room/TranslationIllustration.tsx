/** 語音翻譯面板的原創插圖：兩個人、一個聲音泡泡、中間的翻譯符號。 */
export function TranslationIllustration({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 280 168"
      aria-hidden="true"
      className={className}
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <clipPath id="tx-left-clip">
          <circle cx="70" cy="104" r="48" />
        </clipPath>
        <clipPath id="tx-right-clip">
          <circle cx="210" cy="104" r="48" />
        </clipPath>
      </defs>

      <circle cx="30" cy="34" r="4" fill="#a8c7fa" />
      <circle cx="252" cy="40" r="6" fill="none" stroke="#a8c7fa" strokeWidth="2" />
      <circle cx="246" cy="154" r="3" fill="#d0bcff" />

      {/* 左邊的人 */}
      <circle cx="70" cy="104" r="48" fill="#a8c7fa" />
      <g clipPath="url(#tx-left-clip)">
        <path d="M34 160c2-24 16-37 36-37s34 13 36 37z" fill="#0b57d0" />
        <path d="M62 116h16l-1.5 9h-13z" fill="#d99b74" />
        <circle cx="70" cy="98" r="17" fill="#f1c7a3" />
        <path
          d="M52.5 97c-1.2-12 6.4-20.5 17.5-20.5 10.6 0 18.6 7.6 17.4 19.6-5.8-5.6-13.4-8.2-22.6-6.8-5.4.8-9.6 3.6-12.3 7.7z"
          fill="#3b2a20"
        />
      </g>

      {/* 右邊的人 */}
      <circle cx="210" cy="104" r="48" fill="#d0bcff" />
      <g clipPath="url(#tx-right-clip)">
        <path d="M193 92c0-14 8-22 17-22s18 8 18 22v34h-35z" fill="#5b3a29" />
        <path d="M174 160c2-24 16-37 36-37s34 13 36 37z" fill="#7e57c2" />
        <path d="M202 116h16l-1.5 9h-13z" fill="#c98a63" />
        <circle cx="210" cy="98" r="17" fill="#e8b48f" />
        <path d="M193 96c1-11 8-17 17-17s16 6 17 17c-6-6-14-9-24-6-4 1-7 3-10 6z" fill="#5b3a29" />
      </g>

      {/* 聲音泡泡 */}
      <path d="M118 52l-14 16 24-8z" fill="#ffffff" />
      <rect x="104" y="18" width="76" height="40" rx="20" fill="#ffffff" />
      <g fill="#0b57d0">
        <rect x="121" y="33" width="5" height="10" rx="2.5" />
        <rect x="131" y="28" width="5" height="20" rx="2.5" />
        <rect x="141" y="31" width="5" height="14" rx="2.5" />
        <rect x="151" y="26" width="5" height="24" rx="2.5" />
        <rect x="161" y="33" width="5" height="10" rx="2.5" />
      </g>

      {/* 翻譯符號 */}
      <circle cx="140" cy="112" r="20" fill="#0b57d0" />
      <g
        transform="translate(140 112)"
        fill="none"
        stroke="#ffffff"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M-8 -4.5H7M3.5 -8.5L7.5 -4.5L3.5 -0.5" />
        <path d="M8 4.5H-7M-3.5 0.5L-7.5 4.5L-3.5 8.5" />
      </g>
    </svg>
  );
}
