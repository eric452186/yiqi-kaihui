"use client";

// 「Wi-Fi 連著但其實沒有網路」時瀏覽器不會發出 offline 事件，LiveKit 也要約 15 秒（信令 ping 逾時）
// 才發現斷線。WebRTC 的連線（RTCIceTransport）收不到對方的封包時幾秒內就變成 disconnected，
// 所以這裡看會議用到的每條 WebRTC 連線：任何一條持續斷線 2 秒，就先顯示「正在重新連線」（階段 5）。
// 連線恢復（connected）後提示自動消失；真正的重新連線仍由 LiveKit 處理。

import { useEffect, useState } from "react";
import { RoomEvent, type LocalTrack, type Room } from "livekit-client";
import { ICE_DOWN_GRACE_MS, iceDownSince, iceLooksDown } from "@/lib/reconnect";

const COLLECT_EVENTS = [
  RoomEvent.TrackSubscribed,
  RoomEvent.TrackUnsubscribed,
  RoomEvent.LocalTrackPublished,
  RoomEvent.LocalTrackUnpublished,
  RoomEvent.ConnectionStateChanged,
  RoomEvent.Reconnected,
] as const;

/** 會議用到的 WebRTC 連線是否持續斷線（true＝顯示「正在重新連線」）。 */
export function useWebRtcDown(room: Room): boolean {
  const [down, setDown] = useState(false);

  useEffect(() => {
    const transports = new Map<RTCIceTransport, () => void>();
    let since: number | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const evaluate = () => {
      const now = Date.now();
      since = iceDownSince(
        [...transports.keys()].map((transport) => transport.state),
        since,
        now,
      );
      const isDown = iceLooksDown(since, now);
      setDown(isDown);
      clearTimeout(timer);
      timer = undefined;
      if (since !== null && !isDown) {
        timer = setTimeout(evaluate, ICE_DOWN_GRACE_MS - (now - since) + 20);
      }
    };

    const collect = () => {
      const current = new Set<RTCIceTransport>();
      const add = (transport: RTCIceTransport | null | undefined) => {
        if (transport) current.add(transport);
      };
      for (const participant of room.remoteParticipants.values()) {
        for (const publication of participant.trackPublications.values()) {
          add(publication.track?.receiver?.transport?.iceTransport);
        }
      }
      for (const publication of room.localParticipant.trackPublications.values()) {
        add((publication.track as LocalTrack | undefined)?.sender?.transport?.iceTransport);
      }
      for (const [transport, off] of transports) {
        if (!current.has(transport)) {
          off();
          transports.delete(transport);
        }
      }
      for (const transport of current) {
        if (transports.has(transport)) continue;
        transport.addEventListener("statechange", evaluate);
        transports.set(transport, () => transport.removeEventListener("statechange", evaluate));
      }
      evaluate();
    };

    for (const event of COLLECT_EVENTS) room.on(event, collect);
    collect();
    return () => {
      for (const event of COLLECT_EVENTS) room.off(event, collect);
      for (const off of transports.values()) off();
      transports.clear();
      clearTimeout(timer);
    };
  }, [room]);

  return down;
}
