"use client";

import { Icon } from "@/components/ui/Icon";
import { useCopyToClipboard } from "@/lib/hooks";
import { strings } from "@/lib/strings";
import { SidePanel } from "./SidePanel";

/** 會議詳細資料面板：會議連結＋複製。 */
export function DetailsPanel({ meetingUrl, onClose }: { meetingUrl: string; onClose: () => void }) {
  const { copied, copy } = useCopyToClipboard(meetingUrl);
  return (
    <SidePanel title={strings.details.title} closeLabel={strings.details.close} onClose={onClose}>
      <div className="px-6 pt-6 pb-6">
        <h3 className="text-[13px] leading-5 font-semibold text-cream-soft">
          {strings.details.joiningInfo}
        </h3>
        <p className="mt-2 rounded-xl border border-line-dark bg-raised px-3.5 py-3 font-mono text-[13px] leading-5 break-all text-cream">
          {meetingUrl.replace(/^https?:\/\//, "")}
        </p>
        <button
          type="button"
          onClick={copy}
          className="state-layer focus-ring mt-4 flex h-11 items-center gap-2 rounded-xl border border-line-dark px-4 text-sm font-semibold text-honey"
        >
          <Icon name={copied ? "check" : "copy"} size={20} />
          <span aria-live="polite">{copied ? strings.details.copied : strings.details.copy}</span>
        </button>
      </div>
    </SidePanel>
  );
}
