"use client";

import { useEffect, useRef, useState } from "react";
import { RoomAudioRenderer, RoomContext } from "@livekit/components-react";
import { DisconnectReason, RoomEvent, type Room as LiveKitRoom } from "livekit-client";
import { Room } from "@/components/room/Room";
import { MAX_PARTICIPANTS } from "@/lib/config";
import { useOrigin, useStoredMediaPrefs } from "@/lib/hooks";
import { classifyJoinError, type JoinFailure } from "@/lib/mediaErrors";
import type { MediaPrefs } from "@/lib/mediaPrefs";
import { saveMediaPrefs, takeReadyCardTurn } from "@/lib/storage";
import { strings } from "@/lib/strings";
import { connectToMeeting, type JoinSettings } from "./connectToMeeting";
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
 */
export function MeetingClient({ code }: { code: string }) {
  const origin = useOrigin();
  const storedPrefs = useStoredMediaPrefs();
  const [editedPrefs, setEditedPrefs] = useState<MediaPrefs | null>(null);
  const prefs = editedPrefs ?? storedPrefs;

  const [stage, setStage] = useState<Stage>("prejoin");
  const [room, setRoom] = useState<LiveKitRoom | null>(null);
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [connectionLost, setConnectionLost] = useState(false);
  const [readyCardOpen, setReadyCardOpen] = useState(false);
  // 這次加入的設定；「重新加入」沿用（麥克風／鏡頭改成離開前的狀態）。
  const [joinSettings, setJoinSettings] = useState<JoinSettings | null>(null);
  // 連線中（擋掉連按）；畫面還在不在（連線完成前就離開這頁時，要把剛連上的房間退掉）。
  const joiningRef = useRef(false);
  const mountedRef = useRef(false);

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
        void connected.disconnect();
        return;
      }
      setJoinSettings(settings);
      // 發起人第一次進會議室時跳出「你的會議已準備就緒」。
      if (takeReadyCardTurn(code)) setReadyCardOpen(true);
      setConnectionLost(false);
      setRoom(connected);
      setStage("room");
    } catch (error) {
      setJoinError(joinErrorMessage(classifyJoinError(error)));
    } finally {
      joiningRef.current = false;
      setJoining(false);
    }
  }

  function leave(media: { micOn: boolean; camOn: boolean }) {
    setJoinSettings((settings) => (settings ? { ...settings, ...media } : settings));
    const current = room;
    setRoom(null);
    setReadyCardOpen(false);
    setJoinError(null);
    setStage("left");
    void current?.disconnect();
  }

  // 不是自己掛斷的斷線（網路斷太久、被伺服器中斷…）：到離開頁並說明原因。
  // 離開這個頁面（例如按瀏覽器的上一頁）時也要退出房間，不留下鏡頭還開著的參與者。
  useEffect(() => {
    if (!room) return;
    const onDisconnected = (reason?: DisconnectReason) => {
      if (reason === DisconnectReason.CLIENT_INITIATED) return;
      setRoom(null);
      setReadyCardOpen(false);
      setConnectionLost(true);
      setStage("left");
    };
    room.on(RoomEvent.Disconnected, onDisconnected);
    return () => {
      room.off(RoomEvent.Disconnected, onDisconnected);
      void room.disconnect();
    };
  }, [room]);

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
          onCloseReadyCard={() => setReadyCardOpen(false)}
          onLeave={leave}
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
