"use client";

// 翻譯 Agent 意外離開會議時自動叫回（階段 5）：Agent 不在房間一段時間（src/lib/translatorRecovery.ts），
// 就呼叫 request()（POST /api/translator）。這段時間照規則播原聲並顯示「無法翻譯」（聽音規則已處理）。

import { useEffect, useRef, useState } from "react";
import { RECOVERY_JITTER_MS, translatorRecoveryDueAt } from "@/lib/translatorRecovery";

export function useTranslatorRecovery(
  agentPresent: boolean,
  connected: boolean,
  request: () => Promise<void>,
) {
  const requestRef = useRef(request);
  useEffect(() => {
    requestRef.current = request;
  });
  const state = useRef<{
    agentSeen: boolean;
    missingSince: number | null;
    lastRequestAt: number | null;
    jitterMs: number | null;
  }>({ agentSeen: false, missingSince: null, lastRequestAt: null, jitterMs: null });
  // 請求過一次後重新排下一次（Agent 還沒回來時，30 秒後再請求）。
  const [requests, setRequests] = useState(0);

  useEffect(() => {
    const s = state.current;
    const now = Date.now();
    if (s.jitterMs === null) s.jitterMs = Math.random() * RECOVERY_JITTER_MS;
    if (agentPresent) {
      s.agentSeen = true;
      s.missingSince = null;
      s.lastRequestAt = null;
      return;
    }
    if (s.missingSince === null) s.missingSince = now;
    const due = translatorRecoveryDueAt({
      connected,
      agentPresent,
      agentSeen: s.agentSeen,
      missingSince: s.missingSince,
      lastRequestAt: s.lastRequestAt,
      now,
      jitterMs: s.jitterMs,
    });
    if (due === null) return;
    const timer = setTimeout(
      () => {
        s.lastRequestAt = Date.now();
        void requestRef.current();
        setRequests((count) => count + 1);
      },
      Math.max(0, due - now),
    );
    return () => clearTimeout(timer);
  }, [agentPresent, connected, requests]);
}
