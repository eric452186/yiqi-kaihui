import Link from "next/link";
import { HomeClock } from "@/components/home/HomeClock";
import { strings } from "@/lib/strings";

/**
 * 網址的會議代碼格式不對時顯示（置中的紙色卡片）；右上角是目前時間。
 * （2026-11-14 使用者要求：卡片上標題上面的 logo 拿掉。）
 */
export default function InvalidMeeting() {
  return (
    <main className="paper-grid relative flex min-h-dvh flex-col items-center justify-center px-6 py-16 text-center">
      {/* 右上角的目前時間（和首頁同一個位置）；浮在上面、不佔位置，卡片仍在正中間 */}
      <div className="absolute inset-x-0 top-0 flex h-[72px] items-center justify-end px-6 sm:px-10">
        <HomeClock />
      </div>
      <div className="w-full max-w-[520px] rounded-[28px] border border-line bg-card px-8 py-12 sm:px-12">
        <h1 className="font-display text-[34px] leading-[1.25] font-black text-ink">
          {strings.invalidMeeting.title}
        </h1>
        <p className="mx-auto mt-4 max-w-md text-base leading-7 text-balance break-keep text-ink-soft">
          {strings.invalidMeeting.body}
        </p>
        <Link
          href="/"
          className="state-layer focus-ring stamp mx-auto mt-9 flex h-12 w-fit items-center rounded-xl bg-ink px-6 text-base font-semibold text-on-ink"
        >
          {strings.invalidMeeting.returnHome}
        </Link>
      </div>
    </main>
  );
}
