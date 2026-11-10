/** 首頁原創插圖：視訊畫面＋兩種語言的對話泡泡＋翻譯符號。 */
export function HomeIllustration({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 248 248"
      aria-hidden="true"
      className={className}
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <clipPath id="home-tile-clip">
          <rect x="44" y="78" width="120" height="88" rx="14" />
        </clipPath>
      </defs>

      <circle cx="124" cy="124" r="124" fill="#e8f0fe" />
      <circle cx="58" cy="52" r="5" fill="#a8c7fa" />
      <circle cx="40" cy="186" r="3.5" fill="#0b57d0" opacity="0.35" />
      <circle cx="214" cy="104" r="3" fill="#0b57d0" opacity="0.35" />

      {/* 視訊畫面 */}
      <rect x="44" y="83" width="120" height="88" rx="14" fill="#c9daf8" />
      <rect x="44" y="78" width="120" height="88" rx="14" fill="#ffffff" />
      <g clipPath="url(#home-tile-clip)">
        <rect x="44" y="78" width="120" height="88" fill="#f8fafd" />
        <path d="M66 166c3-25 18-39 38-39s35 14 38 39z" fill="#0b57d0" />
        <path d="M95 128h18l-2 9h-14z" fill="#e8b48f" />
        <circle cx="104" cy="111" r="16" fill="#f1c7a3" />
        <path
          d="M87.5 110.5c-1-11.5 6.5-19.5 17-19.5 10.2 0 17.8 7.2 16.6 18.6-5.3-5.2-12.6-7.8-21.4-6.4-5.2.8-9.4 3.4-12.2 7.3z"
          fill="#3b2a20"
        />
      </g>

      {/* 對話泡泡：中文 */}
      <path d="M150 84l-10 16 22-12z" fill="#0b57d0" />
      <rect x="138" y="46" width="80" height="40" rx="20" fill="#0b57d0" />
      <text
        x="178"
        y="72"
        textAnchor="middle"
        fontSize="18"
        fontWeight="500"
        fill="#ffffff"
      >
        你好
      </text>

      {/* 對話泡泡：英文 */}
      <rect x="140" y="176" width="86" height="38" rx="19" fill="#ffffff" stroke="#a8c7fa" strokeWidth="2" />
      <text
        x="183"
        y="201"
        textAnchor="middle"
        fontSize="17"
        fontWeight="500"
        fill="#0b57d0"
      >
        Hello
      </text>

      {/* 翻譯符號 */}
      <circle cx="194" cy="125" r="19" fill="#a8c7fa" />
      <g
        transform="translate(194 125)"
        fill="none"
        stroke="#062e6f"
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
