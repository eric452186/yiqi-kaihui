"use client";

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { loadDisplayName } from "./storage";

// ── 目前時間（每分鐘更新）────────────────────────────────

function subscribeMinute(onChange: () => void) {
  let timer: ReturnType<typeof setTimeout>;
  const schedule = () => {
    timer = setTimeout(() => {
      onChange();
      schedule();
    }, 60_000 - (Date.now() % 60_000) + 20);
  };
  schedule();
  return () => clearTimeout(timer);
}

function getMinute(): number {
  return Math.floor(Date.now() / 60_000);
}

function getServerMinute(): null {
  return null;
}

/** 目前的分鐘（Date）；伺服器端與剛載入時是 null，避免時區不同造成畫面不一致。 */
export function useMinuteClock(): Date | null {
  const minute = useSyncExternalStore(subscribeMinute, getMinute, getServerMinute);
  return minute === null ? null : new Date(minute * 60_000);
}

// ── 網站網址 ─────────────────────────────────────────────

function subscribeNothing() {
  return () => {};
}

function getOrigin(): string {
  return window.location.origin;
}

function getServerOrigin(): string {
  return "";
}

/** 網站的 origin（例如 http://localhost:3000）；伺服器端是空字串。 */
export function useOrigin(): string {
  return useSyncExternalStore(subscribeNothing, getOrigin, getServerOrigin);
}

// ── 記住的名字 ───────────────────────────────────────────

function subscribeStorage(onChange: () => void) {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}

function getServerDisplayName(): null {
  return null;
}

/** localStorage 裡記住的名字；伺服器端與剛載入時是 null。 */
export function useStoredDisplayName(): string | null {
  return useSyncExternalStore(subscribeStorage, loadDisplayName, getServerDisplayName);
}

// ── 元素尺寸 ─────────────────────────────────────────────

/** 量元素的內容尺寸，尺寸改變時更新（視訊格子排列用）。 */
export function useElementSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize((prev) => (prev.width === width && prev.height === height ? prev : { width, height }));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return [ref, size] as const;
}

// ── 複製到剪貼簿 ─────────────────────────────────────────

/** 複製文字到剪貼簿；成功後 copied 會是 true 約 2 秒（顯示「已複製」）。 */
export function useCopyToClipboard(text: string) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      return;
    }
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 2000);
  }

  return { copied, copy };
}
