"use client";

// 翻譯字幕：接收翻譯 Agent 的 lk.translation 文字串流（取代範例的 CaptionsSidebar，
// 它用 useTextStream 把整場會議的訊息都留在記憶體裡、每次重算）。這裡每收到一則就照
// src/lib/captions.ts 的規則過濾、接進段落，只保留最近 3 段。

import { useEffect, useMemo, useSyncExternalStore } from "react";
import { useRoomContext } from "@livekit/components-react";
import type { Room, TextStreamReader } from "livekit-client";
import {
  appendCaption,
  CAPTION_TOPIC,
  finishSegmentsNotTranslating,
  isTrustedCaptionSender,
  parseCaptionChunk,
  rememberSourceLang,
  shouldShowCaption,
  type CaptionSegment,
} from "@/lib/captions";
import type { ListenMode } from "@/lib/listening";
import type { PreferredLang } from "@/lib/translationLanguages";
import type { TranslationRouting } from "./useTranslationRouting";

export interface TranslatedCaptions {
  /** 字幕區的段落（最多最近 3 段，最新的在最後）。 */
  segments: readonly CaptionSegment[];
  /** 每位講者最近偵測到的原文語言（講者標籤「翻譯自Z」用；key＝identity）。 */
  sourceLangs: ReadonlyMap<string, string>;
}

const EMPTY: TranslatedCaptions = { segments: [], sourceLangs: new Map() };

function getServerSnapshot(): TranslatedCaptions {
  return EMPTY;
}

/**
 * 一個房間＋一種語言的字幕：有人看的時候才註冊 lk.translation 的接收函式。
 * 換語言時建立新的 store（字幕清空，只顯示新語言的字幕）。
 */
function createCaptionStore(room: Room, myLang: PreferredLang) {
  let state = EMPTY;
  let listening: ReadonlyMap<string, ListenMode> = new Map();
  const listeners = new Set<() => void>();
  let registered = false;

  const update = (next: TranslatedCaptions) => {
    if (next.segments === state.segments && next.sourceLangs === state.sourceLangs) return;
    state = next;
    for (const listener of listeners) listener();
  };

  // 每則字幕是一個獨立的文字串流：讀完整則再處理（同一個送出者的訊息依序到達）。
  const handleStream = (reader: TextStreamReader, participantInfo: { identity: string }) => {
    const { id, attributes } = reader.info;
    reader.readAll().then(
      (text) => {
        if (!registered) return;
        const chunk = parseCaptionChunk(attributes, participantInfo.identity, text);
        if (!chunk) return;
        const sender = room.getParticipantByIdentity(participantInfo.identity);
        const trusted = isTrustedCaptionSender(chunk, {
          identity: participantInfo.identity,
          isAgent: sender?.isAgent ?? false,
        });
        const show = shouldShowCaption(chunk, {
          myLang,
          myIdentity: room.localParticipant.identity,
          listening,
        });
        if (!trusted || !show) return;
        const speakerName = room.remoteParticipants.get(chunk.speakerIdentity)?.name || "";
        update({
          segments: appendCaption(state.segments, chunk, { id, speakerName }),
          sourceLangs: rememberSourceLang(state.sourceLangs, chunk),
        });
      },
      () => {
        // 串流沒有收完（例如斷線）：這則字幕不顯示。
      },
    );
  };

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      if (listeners.size === 1) {
        try {
          room.registerTextStreamHandler(CAPTION_TOPIC, handleStream);
          registered = true;
        } catch (error) {
          console.warn("無法接收翻譯字幕", error);
        }
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0 && registered) {
          room.unregisterTextStreamHandler(CAPTION_TOPIC);
          registered = false;
        }
      };
    },
    getSnapshot(): TranslatedCaptions {
      return state;
    },
    /** 聽音規則變了：之後的字幕照新的規則過濾；不再聽 AI 譯音的講者，他還沒結束的那段就此結束。 */
    setListening(next: ReadonlyMap<string, ListenMode>) {
      listening = next;
      update({ ...state, segments: finishSegmentsNotTranslating(state.segments, next) });
    },
  };
}

/**
 * 依「你偏好的語言」與聽音規則顯示翻譯字幕（CLAUDE.md「語言規則」）：只顯示 target_lang＝我的語言、
 * 而且我正在聽那位講者 AI 譯音時的字幕；選原文、同語言、自己的話都沒有字幕。
 */
export function useTranslatedCaptions(
  myLang: PreferredLang,
  routing: TranslationRouting,
): TranslatedCaptions {
  const room = useRoomContext();
  const store = useMemo(() => createCaptionStore(room, myLang), [room, myLang]);
  const listening = useMemo(
    () => new Map([...routing.speakers].map(([identity, route]) => [identity, route.mode])),
    [routing],
  );
  useEffect(() => store.setListening(listening), [store, listening]);
  return useSyncExternalStore(store.subscribe, store.getSnapshot, getServerSnapshot);
}
