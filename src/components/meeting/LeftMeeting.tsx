import Link from "next/link";
import { HomeClock } from "@/components/home/HomeClock";
import { strings } from "@/lib/strings";

/**
 * 離開頁（置中的紙色卡片）：「你已離開會議」、「重新加入」（直接回到同一場會議）、「返回主畫面」。
 * 不是自己掛斷（連線中斷）時多一行說明；重新加入失敗時顯示原因。右上角是目前時間。
 * （2026-11-14 使用者要求：卡片上標題上面的 logo 拿掉。）
 */
export function LeftMeeting({
  connectionLost = false,
  rejoining = false,
  error = null,
  onRejoin,
}: {
  connectionLost?: boolean;
  rejoining?: boolean;
  error?: string | null;
  onRejoin: () => void;
}) {
  return (
    <main className="paper-grid relative flex min-h-dvh flex-col items-center justify-center px-6 py-16 text-center">
      {/* 右上角的目前時間（和首頁同一個位置）；浮在上面、不佔位置，卡片仍在正中間 */}
      <div className="absolute inset-x-0 top-0 flex h-[72px] items-center justify-end px-6 sm:px-10">
        <HomeClock />
      </div>
      <div className="w-full max-w-[520px] rounded-[28px] border border-line bg-card px-8 py-12 sm:px-12">
        <h1 className="font-display text-[34px] leading-[1.25] font-black text-ink">
          {strings.left.title}
        </h1>
        {connectionLost && (
          <p className="mt-3 text-base text-ink-soft">{strings.left.connectionLost}</p>
        )}
        <div className="mt-9 flex flex-wrap justify-center gap-4">
          <button
            type="button"
            onClick={onRejoin}
            disabled={rejoining}
            className="state-layer focus-ring h-12 rounded-xl border border-ink px-6 text-base font-semibold text-ink disabled:cursor-progress disabled:border-line disabled:text-ink-faint"
          >
            {rejoining ? strings.left.rejoining : strings.left.rejoin}
          </button>
          <Link
            href="/"
            className="state-layer focus-ring stamp flex h-12 items-center rounded-xl bg-ink px-6 text-base font-semibold text-on-ink"
          >
            {strings.left.returnHome}
          </Link>
        </div>
        {error && (
          <p role="alert" className="mx-auto mt-6 max-w-[420px] text-sm text-danger">
            {error}
          </p>
        )}
      </div>
    </main>
  );
}
