"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { Icon } from "@/components/ui/Icon";
import { Tooltip } from "@/components/ui/Tooltip";

/**
 * 會議室右側的深色面板外框：標題列（標題、標籤、關閉）＋內容。
 * 打開時焦點移到面板（螢幕閱讀器念出標題，下一個 Tab 是關閉鈕）；Esc 關閉由會議室處理。
 */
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
  const panelRef = useRef<HTMLElement>(null);

  useEffect(() => {
    panelRef.current?.focus({ preventScroll: true });
  }, []);

  return (
    <aside
      ref={panelRef}
      tabIndex={-1}
      aria-labelledby={titleId}
      className="scrollbar-thin my-4 mr-4 flex w-[360px] shrink-0 flex-col overflow-y-auto rounded-2xl bg-panel text-on-dark outline-none max-md:fixed max-md:inset-x-2 max-md:top-2 max-md:bottom-20 max-md:z-30 max-md:m-0 max-md:w-auto"
    >
      <header className="flex shrink-0 items-center gap-3 py-4 pr-3 pl-6">
        <h2 id={titleId} className="min-w-0 flex-1 truncate text-[22px] leading-7">
          {title}
        </h2>
        {badge}
        <Tooltip label={closeLabel} placement="bottom" align="end">
          <button
            type="button"
            aria-label={closeLabel}
            onClick={onClose}
            className="state-layer focus-ring grid size-10 place-items-center rounded-full text-on-dark"
          >
            <Icon name="close" />
          </button>
        </Tooltip>
      </header>
      {children}
    </aside>
  );
}
