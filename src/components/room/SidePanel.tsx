"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { Icon } from "@/components/ui/Icon";
import { Tooltip } from "@/components/ui/Tooltip";

/**
 * 會議室右側的面板外框：貼著右邊、從上到下一整條的抽屜（窄螢幕時改成蓋在畫面上的卡片），
 * 標題列（標題、標籤、關閉）＋內容。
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
      className="scrollbar-thin flex w-[380px] shrink-0 flex-col overflow-y-auto border-l border-line-dark bg-panel text-cream outline-none max-md:fixed max-md:inset-x-2 max-md:top-2 max-md:bottom-22 max-md:z-30 max-md:w-auto max-md:rounded-[20px] max-md:border"
    >
      <header className="flex shrink-0 items-center gap-3 border-b border-line-dark py-3.5 pr-3 pl-6">
        <h2 id={titleId} className="min-w-0 flex-1 truncate font-display text-xl leading-8 font-bold">
          {title}
        </h2>
        {badge}
        <Tooltip label={closeLabel} placement="bottom" align="end">
          <button
            type="button"
            aria-label={closeLabel}
            onClick={onClose}
            className="state-layer focus-ring grid size-10 place-items-center rounded-xl text-cream-soft"
          >
            <Icon name="close" />
          </button>
        </Tooltip>
      </header>
      {children}
    </aside>
  );
}
