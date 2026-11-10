import Link from "next/link";
import { strings } from "@/lib/strings";

/** 離開頁：「你已離開會議」、「重新加入」、「返回主畫面」。 */
export function LeftMeeting({ onRejoin }: { onRejoin: () => void }) {
  return (
    <main className="flex min-h-dvh flex-col items-center px-6 pt-[24vh] text-center">
      <h1 className="text-[36px] leading-[44px] text-on-surface">{strings.left.title}</h1>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <button
          type="button"
          onClick={onRejoin}
          className="state-layer focus-ring h-12 rounded-full border border-outline px-6 text-base font-medium text-primary"
        >
          {strings.left.rejoin}
        </button>
        <Link
          href="/"
          className="state-layer focus-ring flex h-12 items-center rounded-full bg-primary px-6 text-base font-medium text-on-primary"
        >
          {strings.left.returnHome}
        </Link>
      </div>
    </main>
  );
}
