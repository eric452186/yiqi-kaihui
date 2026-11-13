/**
 * 語音翻譯面板的原創插圖（「墨紙」風格）：左邊說話的人、右邊戴耳機聽的人，
 * 中間的聲波經過朱紅的轉換符號變成另一種顏色。顏色跟著 globals.css 的主題。
 */
export function TranslationIllustration({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 320 170"
      aria-hidden="true"
      className={className}
      xmlns="http://www.w3.org/2000/svg"
    >
      {/* 角落的引號「」 */}
      <g
        fill="none"
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="stroke-line-dark"
      >
        <path d="M8 30V10h20" />
        <path d="M312 140v20h-20" />
      </g>

      {/* 左：說話的人（蜂蜜黃） */}
      <rect x="22" y="45" width="80" height="80" rx="25" className="fill-honey" />
      <g className="fill-on-honey">
        <circle cx="49" cy="78" r="4.2" />
        <circle cx="75" cy="78" r="4.2" />
        <rect x="51" y="92" width="22" height="13" rx="6.5" />
      </g>

      {/* 左邊的聲波（原本的聲音） */}
      <g className="fill-cream-soft">
        <rect x="114" y="78" width="5" height="14" rx="2.5" />
        <rect x="123" y="72" width="5" height="26" rx="2.5" />
        <rect x="132" y="76" width="5" height="18" rx="2.5" />
      </g>

      {/* 轉換符號（朱紅） */}
      <circle cx="160" cy="85" r="15" className="fill-seal" />
      <g
        fill="none"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="stroke-on-seal"
      >
        <path d="M153.5 81.5h12M162.5 78.5l3 3-3 3" />
        <path d="M166.5 88.5h-12M157.5 85.5l-3 3 3 3" />
      </g>

      {/* 右邊的聲波（翻譯後的聲音） */}
      <g className="fill-honey">
        <rect x="183" y="76" width="5" height="18" rx="2.5" />
        <rect x="192" y="72" width="5" height="26" rx="2.5" />
        <rect x="201" y="78" width="5" height="14" rx="2.5" />
      </g>

      {/* 右：戴耳機聽的人（紙色） */}
      <path
        d="M214 86v-6a44 44 0 0 1 88 0v6"
        fill="none"
        strokeWidth="5"
        strokeLinecap="round"
        className="stroke-seal"
      />
      <rect x="218" y="45" width="80" height="80" rx="25" className="fill-cream" />
      <g className="fill-seal">
        <rect x="208" y="74" width="13" height="28" rx="6.5" />
        <rect x="295" y="74" width="13" height="28" rx="6.5" />
      </g>
      <g className="fill-ink">
        <circle cx="245" cy="78" r="4.2" />
        <circle cx="271" cy="78" r="4.2" />
      </g>
      <path
        d="M246 94c4 5.5 20 5.5 24 0"
        fill="none"
        strokeWidth="3.4"
        strokeLinecap="round"
        className="stroke-ink"
      />
    </svg>
  );
}
