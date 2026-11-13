"use client";

/**
 * 會議室的提示：工具列上方、置中的紙色小方塊。
 * 用在斷線重連、瀏覽器暫停聲音、麥克風／鏡頭打不開。
 */

export interface RoomNotice {
  id: string;
  text: string;
  /** 正在進行中（例如重新連線）時顯示轉圈圈。 */
  busy?: boolean;
  action?: { label: string; onClick: () => void };
}

export function RoomNotices({
  notices,
  aboveCaptions = false,
}: {
  notices: readonly RoomNotice[];
  /** 字幕區開著時，提示放在字幕區上方（不要蓋住最新的字幕）；高度同 CaptionsArea。 */
  aboveCaptions?: boolean;
}) {
  return (
    <div
      aria-live="polite"
      className={`pointer-events-none absolute inset-x-0 z-30 flex flex-col items-center gap-2 px-4 ${
        aboveCaptions ? "bottom-[calc(5rem+clamp(10rem,26vh,18rem)+0.5rem)]" : "bottom-22"
      }`}
    >
      {notices.map((notice) => (
        <div
          key={notice.id}
          role="status"
          data-testid={`notice-${notice.id}`}
          className="pointer-events-auto flex min-h-12 max-w-[560px] items-center gap-3 rounded-xl bg-cream py-2 pr-2 pl-4 text-sm leading-5 font-medium text-ink shadow-[0_12px_30px_rgb(0_0_0/0.45)] [--focus-ring:var(--color-ink)]"
        >
          {notice.busy && (
            <span
              aria-hidden="true"
              className="size-4 shrink-0 animate-spin rounded-full border-2 border-seal border-t-transparent"
            />
          )}
          <span className="min-w-0 flex-1 pr-2">{notice.text}</span>
          {notice.action && (
            <button
              type="button"
              onClick={notice.action.onClick}
              className="state-layer focus-ring h-9 shrink-0 rounded-lg bg-ink px-3.5 font-semibold text-on-ink"
            >
              {notice.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
