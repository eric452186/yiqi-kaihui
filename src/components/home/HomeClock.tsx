"use client";

import { useMinuteClock } from "@/lib/hooks";
import { formatTimeAndDate } from "@/lib/time";

/**
 * 頁面右上角的目前時間，例如「下午4:01 • 11月10日 週二」。原本只有首頁有；2026-11-14 使用者要求
 * 每一頁都有，所以會前預覽、離開頁、找不到會議頁也用這個（會議室的時間在 RoomHeader）。
 */
export function HomeClock() {
  const now = useMinuteClock();
  // 伺服器端與剛載入時還不知道時間：先不顯示（避免出現空的框）。
  if (!now) return null;
  return (
    <p className="rounded-xl border border-line bg-card/80 px-3.5 py-1.5 font-mono text-[13px] text-ink-soft max-sm:hidden">
      {formatTimeAndDate(now)}
    </p>
  );
}
