"use client";

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { parseMediaPrefs, type MediaPrefs } from "./mediaPrefs";
import { loadDisplayName, loadMediaPrefsRaw } from "./storage";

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

// ── 網路是否連線（瀏覽器的 online／offline 事件）────────────

function subscribeOnlineStatus(onChange: () => void) {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

function getOnlineStatus(): boolean {
  return navigator.onLine;
}

function getServerOnlineStatus(): boolean {
  return true;
}

/** 瀏覽器回報的網路狀態（關掉 Wi-Fi 時馬上變成 false，不用等 LiveKit 發現斷線）。 */
export function useOnlineStatus(): boolean {
  return useSyncExternalStore(subscribeOnlineStatus, getOnlineStatus, getServerOnlineStatus);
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

// ── 除錯模式（網址加 ?debug=1）─────────────────────────────

function getDebugMode(): boolean {
  return new URLSearchParams(window.location.search).get("debug") === "1";
}

function getServerDebugMode(): boolean {
  return false;
}

/** 網址有 ?debug=1 時才顯示除錯面板（開發用，不算功能）。 */
export function useDebugMode(): boolean {
  return useSyncExternalStore(subscribeNothing, getDebugMode, getServerDebugMode);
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

// ── 記住的裝置選擇 ───────────────────────────────────────

function getServerMediaPrefsRaw(): string | null | undefined {
  return undefined;
}

/**
 * localStorage 裡記住的麥克風／鏡頭開關與裝置；伺服器端與剛載入時是 null
 * （這時還不知道使用者的選擇，不要先開鏡頭）。
 */
export function useStoredMediaPrefs(): MediaPrefs | null {
  // 用原始字串當快照（字串內容一樣就是同一個值），再轉成物件。
  const raw = useSyncExternalStore(subscribeStorage, loadMediaPrefsRaw, getServerMediaPrefsRaw);
  return useMemo(() => (raw === undefined ? null : parseMediaPrefs(raw)), [raw]);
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
