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
      <div className="px-6 pb-6">
        <h3 className="text-base font-medium text-on-dark">{strings.details.joiningInfo}</h3>
        <p className="mt-2 text-sm leading-5 break-all text-on-dark-variant">
          {meetingUrl.replace(/^https?:\/\//, "")}
        </p>
        <button
          type="button"
          onClick={copy}
          className="state-layer focus-ring mt-3 -ml-3 flex h-10 items-center gap-2 rounded-full px-3 text-sm font-medium text-active"
        >
          <Icon name="content_copy" size={20} />
          <span aria-live="polite">{copied ? strings.details.copied : strings.details.copy}</span>
        </button>
      </div>
    </SidePanel>
  );
}
