"use client";

import { useId } from "react";
import { Icon } from "@/components/ui/Icon";
import { Tooltip } from "@/components/ui/Tooltip";
import { useCopyToClipboard } from "@/lib/hooks";
import { strings } from "@/lib/strings";

/** 「你的會議已準備就緒」：只給發起會議的人看（會議室左上、上方細列下面的紙色卡片）。 */
export function ReadyCard({ meetingUrl, onClose }: { meetingUrl: string; onClose: () => void }) {
  const titleId = useId();
  const { copied, copy } = useCopyToClipboard(meetingUrl);

  return (
    <section
      aria-labelledby={titleId}
      className="absolute top-[60px] left-4 z-20 w-[380px] max-w-[calc(100%-2rem)] rounded-[22px] border-t-4 border-seal bg-paper p-5 text-ink shadow-[0_18px_44px_rgb(0_0_0/0.5)] [--focus-ring:var(--color-ink)]"
    >
      <div className="flex items-start justify-between gap-4">
        <h2 id={titleId} className="pt-1 font-display text-xl leading-7 font-bold">
          {strings.readyCard.title}
        </h2>
        <Tooltip
          label={strings.readyCard.close}
          placement="bottom"
          align="end"
          tone="dark"
          className="-mt-1 -mr-2 shrink-0"
        >
          <button
            type="button"
            aria-label={strings.readyCard.close}
            onClick={onClose}
            className="state-layer focus-ring grid size-10 shrink-0 place-items-center rounded-xl text-ink-soft"
          >
            <Icon name="close" />
          </button>
        </Tooltip>
      </div>
      <p className="mt-2 text-sm leading-6 break-keep text-ink-soft wrap-anywhere">
        {strings.readyCard.body}
      </p>
      {/* 會議連結要排成一行：正式網址（yiqi-kaihui.vercel.app/abc-defg-hij，35 個字）在 13px 時會差
          幾 px 而斷成兩行，所以字用 12.5px；「已複製」還沒出現時不佔位置（empty:-ml-2 抵掉間距）。
          電腦寬度不換行，「已複製」出現的那 2 秒連結尾端先縮成「…」；手機寬度照舊換行。 */}
      <div className="mt-4 flex items-center gap-2 rounded-xl border border-line-strong bg-card py-1 pr-1 pl-3.5">
        <p className="min-w-0 flex-1 font-mono text-[12.5px] leading-5 break-all text-ink sm:truncate">
          {meetingUrl.replace(/^https?:\/\//, "")}
        </p>
        <span
          aria-live="polite"
          className="shrink-0 text-[13px] font-semibold text-seal empty:-ml-2"
        >
          {copied ? strings.readyCard.copied : ""}
        </span>
        <Tooltip label={strings.readyCard.copyLink} align="end" tone="dark" className="shrink-0">
          <button
            type="button"
            aria-label={strings.readyCard.copyLink}
            onClick={copy}
            className="state-layer focus-ring grid size-10 shrink-0 place-items-center rounded-lg text-ink"
          >
            <Icon name={copied ? "check" : "copy"} />
          </button>
        </Tooltip>
      </div>
    </section>
  );
}
