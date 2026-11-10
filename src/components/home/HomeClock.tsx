"use client";

import { useMinuteClock } from "@/lib/hooks";
import { formatTimeAndDate } from "@/lib/time";

/** 首頁右上角的目前時間，例如「下午4:01 • 11月10日 週二」。 */
export function HomeClock() {
  const now = useMinuteClock();
  return (
    <p className="text-lg text-on-surface-variant max-sm:hidden">
      {now ? formatTimeAndDate(now) : ""}
    </p>
  );
}
