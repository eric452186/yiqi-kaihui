"use client";

import { useMinuteClock } from "@/lib/hooks";
import { formatTime } from "@/lib/time";

/**
 * 會議室上方的細列：左邊會議代碼、右邊目前時間（原本在底部列左邊的「時間｜會議代碼」）。
 * 只是顯示，沒有可以按的東西。（2026-11-14 使用者要求：左上角的 logo 與產品名拿掉。）
 */
export function RoomHeader({ code }: { code: string }) {
  const now = useMinuteClock();

  return (
    <header className="flex h-12 shrink-0 items-center gap-3 px-4">
      <span className="truncate rounded-lg border border-line-dark bg-panel px-2.5 py-1 font-mono text-[13px] leading-4 text-cream-soft">
        {code}
      </span>
      <span className="ml-auto shrink-0 font-mono text-[13px] text-cream-soft">
        {now ? formatTime(now) : ""}
      </span>
    </header>
  );
}
