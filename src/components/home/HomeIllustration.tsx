/**
 * 首頁原創插圖（「墨紙」風格）：墨色的視訊格子、兩種語言的對話框（紙色的「你好」與朱紅的 Hello）、
 * 中間蜂蜜黃的轉換符號，角落是 logo 的引號。顏色跟著 globals.css 的主題。
 */
export function HomeIllustration({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 400 320"
      aria-hidden="true"
      className={className}
      xmlns="http://www.w3.org/2000/svg"
    >
      {/* 角落的引號「」 */}
      <g fill="none" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" className="stroke-seal">
        <path d="M16 58V16h42" />
        <path d="M384 262v42h-42" />
      </g>

      {/* 視訊格子 */}
      <rect x="40" y="70" width="214" height="156" rx="24" className="fill-ink" />
      {/* 頭像：蜂蜜黃的圓角方形與笑臉 */}
      <rect x="112" y="100" width="70" height="70" rx="22" className="fill-honey" />
      <g className="fill-on-honey">
        <circle cx="134" cy="128" r="4" />
        <circle cx="160" cy="128" r="4" />
      </g>
      <path
        d="M132 145c4.5 6 25.5 6 30 0"
        fill="none"
        strokeWidth="3.6"
        strokeLinecap="round"
        className="stroke-on-honey"
      />
      {/* 名字標籤與說話中的聲波 */}
      <rect x="58" y="194" width="62" height="14" rx="7" className="fill-cream" opacity="0.28" />
      <g className="fill-honey">
        <rect x="196" y="194" width="5" height="14" rx="2.5" />
        <rect x="206" y="188" width="5" height="20" rx="2.5" />
        <rect x="216" y="191" width="5" height="17" rx="2.5" />
        <rect x="226" y="197" width="5" height="11" rx="2.5" />
      </g>

      {/* 對話框：中文 */}
      <rect x="236" y="30" width="136" height="72" rx="22" strokeWidth="3" className="fill-card stroke-ink" />
      <path
        d="M264 102l-18 24 44-24"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="fill-card stroke-ink"
      />
      <path d="M267 102h20" strokeWidth="4.5" className="stroke-card" />
      <text
        x="304"
        y="80"
        textAnchor="middle"
        fontSize="34"
        fontWeight="900"
        className="fill-ink font-display"
      >
        你好
      </text>

      {/* 轉換符號 */}
      <g fill="none" strokeWidth="3" strokeLinecap="round" strokeDasharray="1 8" className="stroke-ink">
        <path d="M312 110v18" />
        <path d="M312 194v18" />
      </g>
      <circle cx="312" cy="160" r="27" strokeWidth="3" className="fill-honey stroke-ink" />
      <g fill="none" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" className="stroke-on-honey">
        <path d="M304 149v22M298 165l6 6 6-6" />
        <path d="M320 171v-22M314 155l6-6 6 6" />
      </g>

      {/* 對話框：英文 */}
      <rect x="240" y="218" width="132" height="64" rx="22" className="fill-seal" />
      <text x="306" y="261" textAnchor="middle" fontSize="30" fontWeight="800" className="fill-on-seal">
        Hello
      </text>
    </svg>
  );
}
