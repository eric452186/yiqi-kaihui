"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { RoomAudioRenderer, RoomContext } from "@livekit/components-react";
import { DisconnectReason, RoomEvent } from "livekit-client";
import { Room } from "@/components/room/Room";
import { MAX_PARTICIPANTS } from "@/lib/config";
import { useOrigin, useStoredMediaPrefs } from "@/lib/hooks";
import { classifyJoinError, type JoinFailure } from "@/lib/mediaErrors";
import type { MediaPrefs } from "@/lib/mediaPrefs";
import { RECONNECT_GIVE_UP_MS, RECONNECT_INTERVAL_MS } from "@/lib/reconnect";
import { saveMediaPrefs, takeReadyCardTurn } from "@/lib/storage";
import { strings } from "@/lib/strings";
import {
  connectToMeeting,
  requestTranslator,
  type JoinSettings,
  type MeetingConnection,
} from "./connectToMeeting";
import { LeftMeeting } from "./LeftMeeting";
import { PreJoin } from "./PreJoin";

type Stage = "prejoin" | "room" | "left";

function joinErrorMessage(failure: JoinFailure): string {
  return failure === "roomFull"
    ? strings.joinError.roomFull(MAX_PARTICIPANTS)
    : strings.joinError[failure];
}

/**
 * /[code] 的三個畫面：會前預覽 → 會議室 → 離開頁（網址不變）。
 * 「立即加入」與「重新加入」都在這裡取 token、連進 LiveKit 房間（房間＝會議代碼）。
 * 階段 5：分頁被瀏覽器凍結（手機切到背景、省電）時 livekit-client 會自己斷線（reason＝
 * CLIENT_INITIATED，和自己掛斷一樣）；這時留在會議室畫面，回到分頁就自動重新加入。
 */
export function MeetingClient({ code }: { code: string }) {
  const origin = useOrigin();
  const storedPrefs = useStoredMediaPrefs();
  const [editedPrefs, setEditedPrefs] = useState<MediaPrefs | null>(null);
  const prefs = editedPrefs ?? storedPrefs;

  const [stage, setStage] = useState<Stage>("prejoin");
  const [connection, setConnection] = useState<MeetingConnection | null>(null);
  const room = connection?.room ?? null;
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [connectionLost, setConnectionLost] = useState(false);
  const [readyCardOpen, setReadyCardOpen] = useState(false);
  // 分頁被凍結造成的斷線：正在自動重新加入／剛重新加入（顯示「已重新連線」）。
  const [interrupted, setInterrupted] = useState(false);
  const [rejoined, setRejoined] = useState(false);
  // 這次加入的設定；「重新加入」沿用（麥克風／鏡頭改成離開前的狀態）。
  const [joinSettings, setJoinSettings] = useState<JoinSettings | null>(null);
  // 連線中（擋掉連按）；畫面還在不在（連線完成前就離開這頁時，要把剛連上的房間退掉）。
  const joiningRef = useRef(false);
  const mountedRef = useRef(false);
  // 自己按了掛斷（之後的 Disconnected 不是意外）。
  const leavingRef = useRef(false);
  // 會議中最後的麥克風／鏡頭狀態（自動重新加入時沿用）。
  const mediaRef = useRef<{ micOn: boolean; camOn: boolean } | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  function updatePrefs(patch: Partial<MediaPrefs>) {
    if (!prefs) return;
    const next = { ...prefs, ...patch };
    setEditedPrefs(next);
    saveMediaPrefs(next);
  }

  async function join(settings: JoinSettings) {
    if (joiningRef.current) return;
    joiningRef.current = true;
    setJoining(true);
    setJoinError(null);
    try {
      const connected = await connectToMeeting(code, settings);
      if (!mountedRef.current) {
        void connected.room.disconnect();
        return;
      }
      leavingRef.current = false;
      mediaRef.current = { micOn: settings.micOn, camOn: settings.camOn };
      setJoinSettings(settings);
      // 發起人第一次進會議室時跳出「你的會議已準備就緒」。
      if (takeReadyCardTurn(code)) setReadyCardOpen(true);
      setConnectionLost(false);
      setInterrupted(false);
      setRejoined(false);
      setConnection(connected);
      setStage("room");
    } catch (error) {
      setJoinError(joinErrorMessage(classifyJoinError(error)));
    } finally {
      joiningRef.current = false;
      setJoining(false);
    }
  }

  function leave(media: { micOn: boolean; camOn: boolean }) {
    leavingRef.current = true;
    setJoinSettings((settings) => (settings ? { ...settings, ...media } : settings));
    const current = room;
    setConnection(null);
    setReadyCardOpen(false);
    setJoinError(null);
    setInterrupted(false);
    setRejoined(false);
    setStage("left");
    void current?.disconnect();
  }

  const loseConnection = useCallback(() => {
    setConnection(null);
    setReadyCardOpen(false);
    setInterrupted(false);
    setRejoined(false);
    setConnectionLost(true);
    setStage("left");
  }, []);

  // 不是自己掛斷的斷線：
  // - 分頁被凍結／隱藏時瀏覽器讓 livekit-client 斷線（CLIENT_INITIATED）→ 回到分頁就自動重新加入；
  // - 其他（重連超過 3 分鐘、被伺服器中斷…）→ 到離開頁並說明原因。
  // 離開這個頁面（例如按瀏覽器的上一頁）時也要退出房間，不留下鏡頭還開著的參與者。
  useEffect(() => {
    if (!room) return;
    const onDisconnected = (reason?: DisconnectReason) => {
      if (leavingRef.current) return;
      if (reason === DisconnectReason.CLIENT_INITIATED) {
        setInterrupted(true);
        return;
      }
      loseConnection();
    };
    room.on(RoomEvent.Disconnected, onDisconnected);
    return () => {
      room.off(RoomEvent.Disconnected, onDisconnected);
      void room.disconnect();
    };
  }, [room, loseConnection]);

  // 自動重新加入：分頁看得見、有網路時就試；失敗每 5 秒再試，試了 3 分鐘還不行就到離開頁。
  useEffect(() => {
    if (!interrupted || !joinSettings) return;
    let cancelled = false;
    let busy = false;
    let firstTryAt: number | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const attempt = async () => {
      if (cancelled || busy) return;
      if (document.visibilityState !== "visible" || !navigator.onLine) return;
      busy = true;
      firstTryAt ??= Date.now();
      try {
        const media = mediaRef.current ?? { micOn: joinSettings.micOn, camOn: joinSettings.camOn };
        const connected = await connectToMeeting(code, { ...joinSettings, ...media });
        if (cancelled || !mountedRef.current) {
          void connected.room.disconnect();
          return;
        }
        leavingRef.current = false;
        setJoinSettings((settings) => (settings ? { ...settings, ...media } : settings));
        setConnection(connected);
        setInterrupted(false);
        setRejoined(true);
      } catch {
        if (cancelled) return;
        if (Date.now() - firstTryAt >= RECONNECT_GIVE_UP_MS) {
          loseConnection();
          return;
        }
        clearTimeout(timer);
        timer = setTimeout(() => void attempt(), RECONNECT_INTERVAL_MS);
      } finally {
        busy = false;
      }
    };

    const onBack = () => void attempt();
    document.addEventListener("visibilitychange", onBack);
    window.addEventListener("online", onBack);
    window.addEventListener("pageshow", onBack);
    void attempt();
    return () => {
      cancelled = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onBack);
      window.removeEventListener("online", onBack);
      window.removeEventListener("pageshow", onBack);
    };
  }, [interrupted, joinSettings, code, loseConnection]);

  const onMediaChange = useCallback((media: { micOn: boolean; camOn: boolean }) => {
    mediaRef.current = media;
  }, []);

  const token = connection?.token;
  const onRequestTranslator = useCallback(
    () => (token ? requestTranslator(code, token) : Promise.resolve()),
    [code, token],
  );

  if (stage === "room" && room && joinSettings) {
    return (
      <RoomContext.Provider value={room}>
        <Room
          key={room.localParticipant.identity}
          code={code}
          meetingUrl={`${origin}/${code}`}
          initialMicOn={joinSettings.micOn}
          initialCamOn={joinSettings.camOn}
          readyCardOpen={readyCardOpen}
          interrupted={interrupted}
          rejoined={rejoined}
          onCloseReadyCard={() => setReadyCardOpen(false)}
          onLeave={leave}
          onMediaChange={onMediaChange}
          onRequestTranslator={onRequestTranslator}
        />
        <RoomAudioRenderer />
      </RoomContext.Provider>
    );
  }

  if (stage === "left") {
    return (
      <LeftMeeting
        connectionLost={connectionLost}
        rejoining={joining}
        error={joinError}
        onRejoin={() => {
          // 「重新加入」直接回到同一場會議（不經過會前預覽），沿用離開前的麥克風／鏡頭狀態。
          if (joinSettings) void join(joinSettings);
        }}
      />
    );
  }

  return (
    <PreJoin
      prefs={prefs}
      onChangePrefs={updatePrefs}
      joining={joining}
      error={joinError}
      onJoin={(name, media) => void join({ name, ...media })}
    />
  );
}
