"use client";

import { useId } from "react";
import { Icon } from "@/components/ui/Icon";
import { Tooltip } from "@/components/ui/Tooltip";
import { useCopyToClipboard } from "@/lib/hooks";
import { strings } from "@/lib/strings";

/** 「你的會議已準備就緒」：只給發起會議的人看（左下白色卡片）。 */
export function ReadyCard({ meetingUrl, onClose }: { meetingUrl: string; onClose: () => void }) {
  const titleId = useId();
  const { copied, copy } = useCopyToClipboard(meetingUrl);

  return (
    <section
      aria-labelledby={titleId}
      className="absolute bottom-24 left-4 z-20 w-[360px] max-w-[calc(100vw-2rem)] rounded-xl bg-surface p-6 text-on-surface shadow-[0_4px_8px_3px_rgb(0_0_0/0.15),0_1px_3px_rgb(0_0_0/0.3)] [--focus-ring:var(--color-primary)]"
    >
      <div className="flex items-start justify-between gap-4">
        <h2 id={titleId} className="pt-1 text-lg leading-7">
          {strings.readyCard.title}
        </h2>
        <Tooltip label={strings.readyCard.close} placement="bottom" align="end" tone="dark" className="-mt-1 -mr-3 shrink-0">
          <button
            type="button"
            aria-label={strings.readyCard.close}
            onClick={onClose}
            className="state-layer focus-ring grid size-10 shrink-0 place-items-center rounded-full text-on-surface-variant"
          >
            <Icon name="close" />
          </button>
        </Tooltip>
      </div>
      <p className="mt-3 text-sm leading-5 break-keep text-on-surface-variant wrap-anywhere">
        {strings.readyCard.body}
      </p>
      <div className="mt-4 flex items-center gap-2">
        <p className="min-w-0 flex-1 text-base break-all text-on-surface">
          {meetingUrl.replace(/^https?:\/\//, "")}
        </p>
        <span aria-live="polite" className="shrink-0 text-sm font-medium text-primary">
          {copied ? strings.readyCard.copied : ""}
        </span>
        <Tooltip label={strings.readyCard.copyLink} align="end" tone="dark" className="-mr-2 shrink-0">
          <button
            type="button"
            aria-label={strings.readyCard.copyLink}
            onClick={copy}
            className="state-layer focus-ring grid size-10 shrink-0 place-items-center rounded-full text-on-surface-variant"
          >
            <Icon name="content_copy" />
          </button>
        </Tooltip>
      </div>
    </section>
  );
}
