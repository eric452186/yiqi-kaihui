import Link from "next/link";
import { strings } from "@/lib/strings";

/**
 * 離開頁：「你已離開會議」、「重新加入」（直接回到同一場會議）、「返回主畫面」。
 * 不是自己掛斷（連線中斷）時多一行說明；重新加入失敗時顯示原因。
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
    <main className="flex min-h-dvh flex-col items-center px-6 pt-[24vh] text-center">
      <h1 className="text-[36px] leading-[44px] text-on-surface">{strings.left.title}</h1>
      {connectionLost && (
        <p className="mt-4 text-base text-on-surface-variant">{strings.left.connectionLost}</p>
      )}
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <button
          type="button"
          onClick={onRejoin}
          disabled={rejoining}
          className="state-layer focus-ring h-12 rounded-full border border-outline px-6 text-base font-medium text-primary disabled:cursor-progress disabled:border-on-surface/12 disabled:text-on-surface/38"
        >
          {rejoining ? strings.left.rejoining : strings.left.rejoin}
        </button>
        <Link
          href="/"
          className="state-layer focus-ring flex h-12 items-center rounded-full bg-primary px-6 text-base font-medium text-on-primary"
        >
          {strings.left.returnHome}
        </Link>
      </div>
      {error && (
        <p role="alert" className="mt-6 max-w-[420px] text-sm text-error">
          {error}
        </p>
      )}
    </main>
  );
}
