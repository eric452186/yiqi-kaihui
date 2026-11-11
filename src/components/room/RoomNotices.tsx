"use client";

/**
 * 會議室的提示：底部列上方、置中的淺色小方塊（Meet 的 snackbar 樣式）。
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
        aboveCaptions ? "bottom-[calc(5rem+clamp(10rem,26vh,18rem)+0.5rem)]" : "bottom-24"
      }`}
    >
      {notices.map((notice) => (
        <div
          key={notice.id}
          role="status"
          data-testid={`notice-${notice.id}`}
          className="pointer-events-auto flex min-h-12 max-w-[560px] items-center gap-3 rounded-lg bg-on-dark px-4 py-2 text-sm leading-5 text-on-surface shadow-[0_4px_8px_3px_rgb(0_0_0/0.15),0_1px_3px_rgb(0_0_0/0.3)] [--focus-ring:var(--color-primary)]"
        >
          {notice.busy && (
            <span
              aria-hidden="true"
              className="size-4 shrink-0 animate-spin rounded-full border-2 border-primary border-t-transparent"
            />
          )}
          <span className="min-w-0 flex-1">{notice.text}</span>
          {notice.action && (
            <button
              type="button"
              onClick={notice.action.onClick}
              className="state-layer focus-ring -mr-2 h-9 shrink-0 rounded-full px-3 font-medium text-primary"
            >
              {notice.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
