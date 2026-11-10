"use client";

import { useEffect } from "react";
import { useRoomContext } from "@livekit/components-react";
import { ConnectionState, RoomEvent } from "livekit-client";
import { PARTICIPANT_LANG_ATTR } from "@/lib/config";
import type { PreferredLang } from "@/lib/translationLanguages";

/**
 * 把「你偏好的語言」寫進自己的 participant attributes（lang，沿用範例的屬性名稱），
 * 讓翻譯 Agent 與其他人知道：進房、改語言、重新連線後各寫一次。
 * （每次都送，不先比對本地的 attributes：連續改兩次語言時，本地值可能還是舊的。）
 */
export function useLangAttribute(lang: PreferredLang) {
  const room = useRoomContext();

  useEffect(() => {
    const apply = () => {
      if (room.state !== ConnectionState.Connected) return;
      room.localParticipant.setAttributes({ [PARTICIPANT_LANG_ATTR]: lang }).catch(() => {
        // 送不出去（例如剛好斷線）：重新連線後會再寫一次。
      });
    };
    apply();
    room.on(RoomEvent.Connected, apply);
    room.on(RoomEvent.Reconnected, apply);
    return () => {
      room.off(RoomEvent.Connected, apply);
      room.off(RoomEvent.Reconnected, apply);
    };
  }, [room, lang]);
}
