"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

/**
 * 下拉選單（listbox）：會議室「你偏好的語言」與會前預覽的裝置選單共用。
 * 外觀由呼叫端用 className 決定；選單用 fixed 定位，不會被面板的捲動區裁掉。
 * 鍵盤：↑↓ 移動、Enter／空白鍵選取、Esc 關閉、Home／End 跳到頭尾。
 */

export interface DropdownOption<T extends string> {
  value: T;
  label: string;
}

interface MenuPosition {
  left: number;
  width: number;
  top?: number;
  bottom?: number;
  maxHeight: number;
}

// 選項高度（h-11）與選單自己的上下留白＋框線（p-1.5＋1px 框線）：用來估計選單要多高。
const OPTION_HEIGHT = 44;
const MENU_CHROME = 14;
const VIEWPORT_MARGIN = 8;

export function Dropdown<T extends string>({
  options,
  value,
  onChange,
  menuLabel,
  triggerLabel,
  renderTrigger,
  triggerClassName,
  menuClassName,
  optionClassName,
  menuMinWidth = 0,
  maxMenuHeight = 336,
  reservedBottom = 0,
}: {
  options: readonly DropdownOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** 選單（listbox）的名稱，給螢幕閱讀器。 */
  menuLabel: string;
  /** 按鈕的名稱；按鈕內容本身就能說明時可省略。 */
  triggerLabel?: string;
  renderTrigger: (state: { open: boolean; selected: DropdownOption<T> | undefined }) => ReactNode;
  triggerClassName: string;
  menuClassName: string;
  optionClassName: string;
  menuMinWidth?: number;
  maxMenuHeight?: number;
  /** 視窗底部要留給其他元件的高度（例如會議室底部列），選單不會蓋過去。 */
  reservedBottom?: number;
}) {
  const id = useId();
  const listId = `${id}-listbox`;
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [position, setPosition] = useState<MenuPosition | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  const open = position !== null;
  const selectedIndex = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );

  function openMenu() {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom - reservedBottom - VIEWPORT_MARGIN;
    const spaceAbove = rect.top - VIEWPORT_MARGIN;
    const wanted = Math.min(maxMenuHeight, options.length * OPTION_HEIGHT + MENU_CHROME);
    const below = spaceBelow >= wanted || spaceBelow >= spaceAbove;
    const width = Math.max(rect.width, menuMinWidth);
    const left = Math.max(
      VIEWPORT_MARGIN,
      Math.min(rect.left, window.innerWidth - width - VIEWPORT_MARGIN),
    );
    setPosition(
      below
        ? { left, width, top: rect.bottom + 4, maxHeight: Math.min(wanted, spaceBelow - 4) }
        : {
            left,
            width,
            bottom: window.innerHeight - rect.top + 4,
            maxHeight: Math.min(wanted, spaceAbove - 4),
          },
    );
    setActiveIndex(selectedIndex);
  }

  function closeMenu(returnFocus = true) {
    setPosition(null);
    if (returnFocus) triggerRef.current?.focus();
  }

  function choose(index: number) {
    const option = options[index];
    if (option && option.value !== value) onChange(option.value);
    closeMenu();
  }

  // 開啟時：焦點移到選單；點選單外面、捲動頁面或縮放視窗就關閉。
  useEffect(() => {
    if (!open) return;
    listRef.current?.focus();

    const isInside = (target: EventTarget | null) =>
      target instanceof Node &&
      (listRef.current?.contains(target) || triggerRef.current?.contains(target));
    const onPointerDown = (event: PointerEvent) => {
      if (!isInside(event.target)) setPosition(null);
    };
    const onScroll = (event: Event) => {
      if (!isInside(event.target)) setPosition(null);
    };
    const onResize = () => setPosition(null);

    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
    };
  }, [open]);

  // 目前選項保持在可見範圍內。
  useEffect(() => {
    if (!open) return;
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [open, activeIndex]);

  function onTriggerKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (!open && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      event.preventDefault();
      openMenu();
    }
  }

  function onListKeyDown(event: KeyboardEvent<HTMLUListElement>) {
    const last = options.length - 1;
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        setActiveIndex((index) => Math.min(last, index + 1));
        break;
      case "ArrowUp":
        event.preventDefault();
        setActiveIndex((index) => Math.max(0, index - 1));
        break;
      case "Home":
        event.preventDefault();
        setActiveIndex(0);
        break;
      case "End":
        event.preventDefault();
        setActiveIndex(last);
        break;
      case "Enter":
      case " ":
        event.preventDefault();
        choose(activeIndex);
        break;
      case "Escape":
        event.preventDefault();
        event.stopPropagation();
        closeMenu();
        break;
      case "Tab":
        closeMenu(false);
        break;
    }
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={triggerLabel}
        className={triggerClassName}
        onClick={() => (open ? closeMenu() : openMenu())}
        onKeyDown={onTriggerKeyDown}
      >
        {renderTrigger({ open, selected: options[selectedIndex] })}
      </button>
      {position && (
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          tabIndex={-1}
          aria-label={menuLabel}
          aria-activedescendant={`${id}-option-${activeIndex}`}
          className={menuClassName}
          style={{
            position: "fixed",
            zIndex: 50,
            left: position.left,
            width: position.width,
            top: position.top,
            bottom: position.bottom,
            maxHeight: position.maxHeight,
          }}
          onKeyDown={onListKeyDown}
        >
          {options.map((option, index) => (
            <li
              key={option.value}
              id={`${id}-option-${index}`}
              role="option"
              aria-selected={option.value === value}
              data-index={index}
              data-active={index === activeIndex ? "" : undefined}
              className={optionClassName}
              onPointerMove={() => setActiveIndex(index)}
              onClick={() => choose(index)}
            >
              {option.label}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
