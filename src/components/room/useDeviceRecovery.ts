"use client";

// 會議中麥克風／鏡頭被拔掉（階段 5）。livekit-client 收到裝置的 ended 事件時，會自動改用預設裝置
// （LocalParticipant.handleTrackEnded → restartTrack，成功發出 Restarted）；完全沒有裝置時它把
// 麥克風／鏡頭關掉（發出 Muted）。這裡依結果通知會議室顯示提示，並在裝置接回來時自動重新開啟。

import { useEffect, useRef } from "react";
import {
  ParticipantEvent,
  Room,
  RoomEvent,
  Track,
  TrackEvent,
  type LocalTrack,
  type LocalTrackPublication,
} from "livekit-client";
import { DEVICE_LOSS_WINDOW_MS, type DeviceKind, type DeviceNoticeType } from "@/lib/deviceRecovery";

export interface DeviceRecoveryEvent {
  kind: DeviceKind;
  /** cleared＝不用再等裝置了（例如自己手動重新開啟），提示可以拿掉。 */
  type: DeviceNoticeType | "cleared";
  deviceLabel: string;
}

const SOURCE_OF: Record<DeviceKind, Track.Source> = {
  audio: Track.Source.Microphone,
  video: Track.Source.Camera,
};

export function useDeviceRecovery(room: Room, onEvent: (event: DeviceRecoveryEvent) => void) {
  const onEventRef = useRef(onEvent);
  useEffect(() => {
    onEventRef.current = onEvent;
  });

  useEffect(() => {
    // 因為沒有裝置而被關掉、等裝置接回來就自動開啟的種類。
    const waiting = new Set<DeviceKind>();
    const detachers = new Map<LocalTrack, () => void>();
    const emit = (event: DeviceRecoveryEvent) => onEventRef.current(event);

    const attach = (track: LocalTrack | undefined) => {
      if (!track || detachers.has(track)) return;
      const kind: DeviceKind | null =
        track.source === Track.Source.Microphone
          ? "audio"
          : track.source === Track.Source.Camera
            ? "video"
            : null;
      if (!kind) return;
      let lostAt = 0;
      const justLost = () => lostAt > 0 && Date.now() - lostAt < DEVICE_LOSS_WINDOW_MS;
      const onEnded = () => {
        lostAt = Date.now();
      };
      const onRestarted = () => {
        if (!justLost()) return;
        lostAt = 0;
        waiting.delete(kind);
        emit({ kind, type: "switched", deviceLabel: track.mediaStreamTrack?.label ?? "" });
      };
      const onMuted = () => {
        if (!justLost()) return;
        lostAt = 0;
        waiting.add(kind);
        emit({ kind, type: "missing", deviceLabel: "" });
      };
      const onUnmuted = () => {
        if (waiting.delete(kind)) emit({ kind, type: "cleared", deviceLabel: "" });
      };
      track.on(TrackEvent.Ended, onEnded);
      track.on(TrackEvent.Restarted, onRestarted);
      track.on(TrackEvent.Muted, onMuted);
      track.on(TrackEvent.Unmuted, onUnmuted);
      detachers.set(track, () => {
        track.off(TrackEvent.Ended, onEnded);
        track.off(TrackEvent.Restarted, onRestarted);
        track.off(TrackEvent.Muted, onMuted);
        track.off(TrackEvent.Unmuted, onUnmuted);
      });
    };

    const onPublished = (publication: LocalTrackPublication) => attach(publication.track);
    const onUnpublished = (publication: LocalTrackPublication) => {
      const track = publication.track;
      if (!track) return;
      detachers.get(track)?.();
      detachers.delete(track);
    };

    // 裝置接上（devicechange）：等待中的麥克風／鏡頭自動重新開啟。
    let reopening = false;
    const onDevicesChanged = async () => {
      if (reopening || waiting.size === 0) return;
      reopening = true;
      try {
        for (const kind of [...waiting]) {
          const devices = await Room.getLocalDevices(
            kind === "audio" ? "audioinput" : "videoinput",
            false,
          ).catch(() => []);
          if (!devices.some((device) => device.deviceId)) continue;
          try {
            if (kind === "audio") await room.localParticipant.setMicrophoneEnabled(true);
            else await room.localParticipant.setCameraEnabled(true);
          } catch {
            continue; // 還打不開：等下一次 devicechange
          }
          waiting.delete(kind);
          const track = room.localParticipant.getTrackPublication(SOURCE_OF[kind])?.track;
          emit({ kind, type: "restored", deviceLabel: track?.mediaStreamTrack?.label ?? "" });
        }
      } finally {
        reopening = false;
      }
    };

    const local = room.localParticipant;
    for (const publication of local.trackPublications.values()) attach(publication.track);
    local.on(ParticipantEvent.LocalTrackPublished, onPublished);
    local.on(ParticipantEvent.LocalTrackUnpublished, onUnpublished);
    room.on(RoomEvent.MediaDevicesChanged, onDevicesChanged);
    return () => {
      local.off(ParticipantEvent.LocalTrackPublished, onPublished);
      local.off(ParticipantEvent.LocalTrackUnpublished, onUnpublished);
      room.off(RoomEvent.MediaDevicesChanged, onDevicesChanged);
      for (const detach of detachers.values()) detach();
      detachers.clear();
    };
  }, [room]);
}
