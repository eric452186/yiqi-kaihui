"use client";

import { useState } from "react";
import { Room } from "@/components/room/Room";
import { useOrigin } from "@/lib/hooks";
import { takeReadyCardTurn } from "@/lib/storage";
import { LeftMeeting } from "./LeftMeeting";
import { PreJoin } from "./PreJoin";

type Stage = "prejoin" | "room" | "left";

/** /[code] 的三個畫面：會前預覽 → 會議室 → 離開頁（網址不變）。 */
export function MeetingClient({ code }: { code: string }) {
  const origin = useOrigin();
  const [stage, setStage] = useState<Stage>("prejoin");
  const [displayName, setDisplayName] = useState("");
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [readyCardOpen, setReadyCardOpen] = useState(false);

  function enterRoom() {
    // 發起人第一次進會議室時跳出「你的會議已準備就緒」。
    if (takeReadyCardTurn(code)) setReadyCardOpen(true);
    setStage("room");
  }

  if (stage === "prejoin") {
    return (
      <PreJoin
        micOn={micOn}
        camOn={camOn}
        onToggleMic={() => setMicOn((on) => !on)}
        onToggleCam={() => setCamOn((on) => !on)}
        onJoin={(name) => {
          setDisplayName(name);
          enterRoom();
        }}
      />
    );
  }

  if (stage === "room") {
    return (
      <Room
        code={code}
        displayName={displayName}
        micOn={micOn}
        camOn={camOn}
        meetingUrl={`${origin}/${code}`}
        readyCardOpen={readyCardOpen}
        onToggleMic={() => setMicOn((on) => !on)}
        onToggleCam={() => setCamOn((on) => !on)}
        onCloseReadyCard={() => setReadyCardOpen(false)}
        onLeave={() => {
          setReadyCardOpen(false);
          setStage("left");
        }}
      />
    );
  }

  return <LeftMeeting onRejoin={enterRoom} />;
}
