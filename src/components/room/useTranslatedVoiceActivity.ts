"use client";

// 說話亮框的補充（階段 5，2026-11-11 與使用者確認）：我正在聽某位講者的 AI 譯音時，那條譯音
// 有聲音，他的格子就亮框。LiveKit 伺服器只把「誰在說話」告訴有訂閱那個人任何一條影音的人；
// 聽譯音時不訂閱講者的原聲，講者又關著鏡頭就收不到，所以改看我實際聽到的譯音（判斷在
// src/lib/voiceActivity.ts）。只在有人需要量的時候才開 AudioContext 和計時器，不用時全部關掉。

import { useEffect, useMemo, useSyncExternalStore } from "react";
import { useRoomContext } from "@livekit/components-react";
import type { Room } from "livekit-client";
import { pickTranslatorAgent } from "@/lib/listening";
import {
  NO_VOICE,
  peakLevel,
  sameSet,
  updateVoiceActivity,
  type VoiceActivity,
} from "@/lib/voiceActivity";
import type { TranslationRouting } from "./useTranslationRouting";

const POLL_MS = 100;
const EMPTY: ReadonlySet<string> = new Set<string>();

function getServerSnapshot(): ReadonlySet<string> {
  return EMPTY;
}

interface Meter {
  source: MediaStreamAudioSourceNode;
  analyser: AnalyserNode;
  data: Float32Array<ArrayBuffer>;
}

/** 一個房間的「哪些講者的譯音現在有聲音」：有人看、而且有正在聽的譯音時才量音量。 */
function createVoiceActivityStore(room: Room) {
  let snapshot = EMPTY;
  const listeners = new Set<() => void>();
  /** 講者 identity → 我正在聽的譯音音軌名稱。 */
  let targets: ReadonlyMap<string, string> = new Map();
  const activity = new Map<string, VoiceActivity>();
  const meters = new Map<MediaStreamTrack, Meter>();
  let context: AudioContext | null = null;
  /** 正在等它開始運作（resume）的 AudioContext：同一個只等一次。 */
  let resuming: AudioContext | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;

  const publish = (next: ReadonlySet<string>) => {
    if (sameSet(snapshot, next)) return;
    snapshot = next.size === 0 ? EMPTY : next;
    for (const listener of listeners) listener();
  };

  const levelOf = (track: MediaStreamTrack): number => {
    try {
      const current = (context ??= new AudioContext());
      if (current.state === "suspended" && resuming !== current) {
        // 瀏覽器還不讓這個分頁分析聲音時，resume() 會一直等到可以為止：同一個 AudioContext
        // 只等一次，不要每 0.1 秒多留一個等待中的 promise。
        resuming = current;
        void current
          .resume()
          .catch(() => {})
          .finally(() => {
            if (resuming === current) resuming = null;
          });
      }
      let meter = meters.get(track);
      if (!meter) {
        // 只接到分析器、不接到喇叭：聲音仍由 RoomAudioRenderer 的 <audio> 播放，不會多播一次。
        const source = current.createMediaStreamSource(new MediaStream([track]));
        const analyser = current.createAnalyser();
        analyser.fftSize = 512;
        source.connect(analyser);
        meter = { source, analyser, data: new Float32Array(analyser.fftSize) };
        meters.set(track, meter);
      }
      meter.analyser.getFloatTimeDomainData(meter.data);
      return peakLevel(meter.data);
    } catch {
      return 0; // 這個瀏覽器量不到音量：就不亮框（和以前一樣）。
    }
  };

  const tick = () => {
    const translator = pickTranslatorAgent(
      [...room.remoteParticipants.values()].filter((participant) => participant.isAgent),
    );
    const now = Date.now();
    const used = new Set<MediaStreamTrack>();
    const active = new Set<string>();
    for (const [identity, trackName] of targets) {
      let level = 0;
      for (const publication of translator?.audioTrackPublications.values() ?? []) {
        const track = publication.track?.mediaStreamTrack;
        if (publication.trackName !== trackName || !publication.isSubscribed || !track) continue;
        used.add(track);
        level = Math.max(level, levelOf(track));
      }
      const next = updateVoiceActivity(activity.get(identity) ?? NO_VOICE, level, now);
      activity.set(identity, next);
      if (next.active) active.add(identity);
    }
    for (const identity of [...activity.keys()]) {
      if (!targets.has(identity)) activity.delete(identity);
    }
    for (const [track, meter] of meters) {
      if (used.has(track)) continue;
      meter.source.disconnect();
      meters.delete(track);
    }
    publish(active);
  };

  const stop = () => {
    clearInterval(timer);
    timer = undefined;
    activity.clear();
    for (const meter of meters.values()) meter.source.disconnect();
    meters.clear();
    void context?.close().catch(() => {});
    context = null;
    resuming = null;
    publish(EMPTY);
  };

  /** 有人在看、而且有正在聽的譯音才量；否則把計時器和 AudioContext 都關掉。 */
  const sync = () => {
    const needed = listeners.size > 0 && targets.size > 0;
    if (needed && timer === undefined) timer = setInterval(tick, POLL_MS);
    else if (!needed && timer !== undefined) stop();
  };

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      sync();
      return () => {
        listeners.delete(listener);
        sync();
      };
    },
    getSnapshot(): ReadonlySet<string> {
      return snapshot;
    },
    setTargets(next: ReadonlyMap<string, string>) {
      targets = next;
      sync();
    },
  };
}

/** 我正在聽 AI 譯音的講者裡，譯音現在有聲音的人（identity）。 */
export function useTranslatedVoiceActivity(routing: TranslationRouting): ReadonlySet<string> {
  const room = useRoomContext();
  const store = useMemo(() => createVoiceActivityStore(room), [room]);
  const targets = useMemo(() => {
    const map = new Map<string, string>();
    for (const route of routing.speakers.values()) {
      if (route.mode === "translation" && route.trackName) map.set(route.identity, route.trackName);
    }
    return map;
  }, [routing]);
  useEffect(() => store.setTargets(targets), [store, targets]);
  return useSyncExternalStore(store.subscribe, store.getSnapshot, getServerSnapshot);
}
