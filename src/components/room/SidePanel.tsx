"use client";

import { useId, type ReactNode } from "react";
import { Icon } from "@/components/ui/Icon";

/** 會議室右側的深色面板外框：標題列（標題、標籤、關閉）＋內容。 */
export function SidePanel({
  title,
  badge,
  closeLabel,
  onClose,
  children,
}: {
  title: string;
  badge?: ReactNode;
  closeLabel: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const titleId = useId();
  return (
    <aside
      aria-labelledby={titleId}
      className="scrollbar-thin my-4 mr-4 flex w-[360px] shrink-0 flex-col overflow-y-auto rounded-2xl bg-panel text-on-dark max-md:fixed max-md:inset-x-2 max-md:top-2 max-md:bottom-20 max-md:z-30 max-md:m-0 max-md:w-auto"
    >
      <header className="flex shrink-0 items-center gap-3 py-4 pr-3 pl-6">
        <h2 id={titleId} className="min-w-0 flex-1 truncate text-[22px] leading-7">
          {title}
        </h2>
        {badge}
        <button
          type="button"
          aria-label={closeLabel}
          title={closeLabel}
          onClick={onClose}
          className="state-layer focus-ring grid size-10 place-items-center rounded-full text-on-dark"
        >
          <Icon name="close" />
        </button>
      </header>
      {children}
    </aside>
  );
}
