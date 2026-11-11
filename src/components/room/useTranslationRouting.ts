"use client";

// 聽音路由：改寫自範例的 useTranslationRouting（階段 2 前放在 src/components/room/example/）。
// 規則照 CLAUDE.md「語言規則」，判斷寫在 src/lib/listening.ts（純函式、有單元測試）；
// 這裡只負責聽房間事件、套用訂閱。連線時關掉了自動訂閱（connectToMeeting.ts），
// 所以只有這裡訂閱的聲音會被 RoomAudioRenderer 播出來：不訂閱＝不播，背景不會留原音。

import { useMemo, useSyncExternalStore } from "react";
import { useRoomContext } from "@livekit/components-react";
import { RoomEvent, Track, type Room } from "livekit-client";
import { PARTICIPANT_LANG_ATTR } from "@/lib/config";
import {
  parseTranslationTrackName,
  pickTranslatorAgent,
  planListening,
  shouldSubscribe,
  type ListenMode,
} from "@/lib/listening";
import type { PreferredLang } from "@/lib/translationLanguages";

/** 一位遠端的人：他的 lang，以及我聽他的方式。 */
export interface SpeakerRoute {
  identity: string;
  lang: string | undefined;
  mode: ListenMode;
  /** mode＝translation 時正在播的譯音音軌名稱。 */
  trackName: string | null;
}

/** 實際訂閱中（正在播放）的一條遠端聲音（除錯面板用）。 */
export interface SubscribedAudio {
  ownerIdentity: string;
  ownerIsAgent: boolean;
  trackName: string;
}

export interface TranslationRouting {
  /** key＝遠端的人的 identity（不含翻譯 Agent）。 */
  speakers: ReadonlyMap<string, SpeakerRoute>;
  agentPresent: boolean;
  subscribedAudio: readonly SubscribedAudio[];
}

const EMPTY: TranslationRouting = { speakers: new Map(), agentPresent: false, subscribedAudio: [] };

function getServerSnapshot(): TranslationRouting {
  return EMPTY;
}

// 這些事件發生時重新計算：參與者進出、lang 改變、音軌發布／訂閱、誰在說話、重新連線。
const ROUTING_EVENTS = [
  RoomEvent.ParticipantConnected,
  RoomEvent.ParticipantDisconnected,
  RoomEvent.ParticipantAttributesChanged,
  RoomEvent.TrackPublished,
  RoomEvent.TrackUnpublished,
  RoomEvent.TrackSubscribed,
  RoomEvent.TrackUnsubscribed,
  RoomEvent.TrackSubscriptionFailed,
  RoomEvent.ActiveSpeakersChanged,
  RoomEvent.ConnectionStateChanged,
  RoomEvent.Reconnected,
] as const;

/**
 * 一個房間＋一種語言的路由：開始監聽後，每次房間有變化就重算聽音規則、套用訂閱，
 * 並提供給畫面用的快照（useSyncExternalStore）。換語言時建立新的 store，計時也重來。
 */
function createRoutingStore(room: Room, myLang: PreferredLang) {
  let snapshot = EMPTY;
  let snapshotKey = "";
  const listeners = new Set<() => void>();
  let waitStartedAt = new Map<string, number>();
  let previousTranslationTracks: ReadonlySet<string> = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const update = () => {
    clearTimeout(timer);
    timer = undefined;

    const remotes = [...room.remoteParticipants.values()];
    const people = remotes.filter((participant) => !participant.isAgent);
    // 兩個翻譯 Agent 同時在房間時（叫回 Agent 剛好同時發生），只聽其中一個，不會聽到兩份譯音。
    const translator = pickTranslatorAgent(remotes.filter((participant) => participant.isAgent));
    const agentPresent = translator !== undefined;

    const translationTracks = new Set<string>();
    for (const publication of translator?.audioTrackPublications.values() ?? []) {
      if (parseTranslationTrackName(publication.trackName)) {
        translationTracks.add(publication.trackName);
      }
    }

    const plan = planListening({
      myLang,
      speakers: people.map((participant) => ({
        identity: participant.identity,
        lang: participant.attributes[PARTICIPANT_LANG_ATTR],
        speaking: participant.isSpeaking,
        micOn: participant.isMicrophoneEnabled,
      })),
      agentPresent,
      translationTracks,
      previousTranslationTracks,
      waitStartedAt,
      now: Date.now(),
    });
    waitStartedAt = plan.waitStartedAt;
    previousTranslationTracks = translationTracks;

    // 套用訂閱：只有「想不想訂閱」改變時才送出請求。
    const subscribedAudio: SubscribedAudio[] = [];
    for (const participant of remotes) {
      for (const publication of participant.trackPublications.values()) {
        const kind =
          publication.kind === Track.Kind.Video
            ? "video"
            : publication.kind === Track.Kind.Audio
              ? "audio"
              : null;
        if (!kind) continue;
        const desired =
          participant.isAgent && participant !== translator
            ? false
            : shouldSubscribe(
                {
                  ownerIdentity: participant.identity,
                  ownerIsAgent: participant.isAgent,
                  kind,
                  trackName: publication.trackName,
                },
                plan.speakers,
              );
        if (publication.isDesired !== desired) publication.setSubscribed(desired);
        if (kind === "audio" && publication.isSubscribed) {
          subscribedAudio.push({
            ownerIdentity: participant.identity,
            ownerIsAgent: participant.isAgent,
            trackName: publication.trackName,
          });
        }
      }
    }

    const speakers = new Map<string, SpeakerRoute>();
    for (const participant of people) {
      const listening = plan.speakers.get(participant.identity);
      if (!listening) continue;
      speakers.set(participant.identity, {
        identity: participant.identity,
        lang: participant.attributes[PARTICIPANT_LANG_ATTR],
        mode: listening.mode,
        trackName: listening.trackName,
      });
    }

    const key = JSON.stringify([[...speakers.values()], agentPresent, subscribedAudio]);
    if (key !== snapshotKey) {
      snapshotKey = key;
      snapshot = { speakers, agentPresent, subscribedAudio };
      for (const listener of listeners) listener();
    }

    // 有講者正在等譯音：到 5 秒時再算一次（決定要不要改播原聲）。
    if (plan.nextCheckAt !== null) {
      timer = setTimeout(update, Math.max(0, plan.nextCheckAt - Date.now()));
    }
  };

  const start = () => {
    for (const event of ROUTING_EVENTS) room.on(event, update);
    update();
  };

  const stop = () => {
    for (const event of ROUTING_EVENTS) room.off(event, update);
    clearTimeout(timer);
    timer = undefined;
  };

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      if (listeners.size === 1) start();
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) stop();
      };
    },
    getSnapshot(): TranslationRouting {
      return snapshot;
    },
  };
}

/** 依「你偏好的語言」決定每位講者聽原聲、AI 譯音或備援，並回傳給畫面（標籤、除錯面板）用的狀態。 */
export function useTranslationRouting(myLang: PreferredLang): TranslationRouting {
  const room = useRoomContext();
  const store = useMemo(() => createRoutingStore(room, myLang), [room, myLang]);
  return useSyncExternalStore(store.subscribe, store.getSnapshot, getServerSnapshot);
}
