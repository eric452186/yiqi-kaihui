"use client";

import { useEffect, useRef, useState, type FocusEvent, type PointerEvent, type ReactNode } from "react";

/**
 * 滑鼠提示文字（Meet 風格的 Material 3 plain tooltip，階段 5）：滑鼠停在按鈕上 0.5 秒，或用鍵盤
 * 移到按鈕上時出現；移開、按下或按 Esc 就消失。只用在只有圖示的按鈕（與裝置選單：顯示完整名稱）。
 * 按鈕本身已有 aria-label（同一段文字），所以提示只給眼睛看（aria-hidden），螢幕閱讀器不會念兩次。
 */

const HOVER_DELAY_MS = 500;

const PLACEMENT = {
  top: "bottom-full mb-2",
  bottom: "top-full mt-2",
} as const;

const ALIGN = {
  center: "left-1/2 -translate-x-1/2",
  start: "left-0",
  end: "right-0",
} as const;

const TONE = {
  // 會議室（深色背景）用淺色提示；淺色頁面（首頁、會前預覽）用深色提示。
  light: "bg-on-dark text-on-surface",
  dark: "bg-inverse text-on-inverse",
} as const;

export function Tooltip({
  label,
  placement = "top",
  align = "center",
  tone = "light",
  className = "",
  children,
}: {
  label: string;
  placement?: keyof typeof PLACEMENT;
  align?: keyof typeof ALIGN;
  tone?: keyof typeof TONE;
  className?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  const hide = () => {
    clearTimeout(timer.current);
    setOpen(false);
  };

  const onPointerEnter = (event: PointerEvent) => {
    if (event.pointerType !== "mouse") return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(true), HOVER_DELAY_MS);
  };

  const onFocus = (event: FocusEvent) => {
    // 只有鍵盤聚焦（:focus-visible）才顯示；滑鼠點按鈕不跳提示。
    if (event.target instanceof Element && event.target.matches(":focus-visible")) {
      clearTimeout(timer.current);
      setOpen(true);
    }
  };

  return (
    <span
      className={`relative inline-flex ${className}`}
      onPointerEnter={onPointerEnter}
      onPointerLeave={hide}
      onPointerDown={hide}
      onFocus={onFocus}
      onBlur={hide}
    >
      {children}
      {open && (
        <span
          aria-hidden="true"
          data-testid="tooltip"
          className={`pointer-events-none absolute z-50 rounded-[4px] px-2 py-1 text-xs leading-4 font-medium whitespace-nowrap shadow-[0_1px_3px_rgb(0_0_0/0.3)] ${PLACEMENT[placement]} ${ALIGN[align]} ${TONE[tone]}`}
        >
          {label}
        </span>
      )}
    </span>
  );
}
