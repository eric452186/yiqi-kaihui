"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  useAudioPlayback,
  useConnectionState,
  useLocalParticipant,
  useRemoteParticipants,
  useRoomContext,
  useTrackToggle,
} from "@livekit/components-react";
import { ConnectionState, RoomEvent, Track } from "livekit-client";
import { NATIVE_LANG } from "@/lib/config";
import { useDebugMode, useOnlineStatus } from "@/lib/hooks";
import { translationChipFor, type TranslationChipState } from "@/lib/listening";
import { classifyMediaError, type MediaKind } from "@/lib/mediaErrors";
import { loadPreferredLang, savePreferredLang } from "@/lib/storage";
import { strings } from "@/lib/strings";
import type { PreferredLang } from "@/lib/translationLanguages";
import { CaptionsArea } from "./CaptionsArea";
import { ControlBar } from "./ControlBar";
import { DebugPanel } from "./DebugPanel";
import { DetailsPanel } from "./DetailsPanel";
import { SelfView } from "./ParticipantTile";
import { ReadyCard } from "./ReadyCard";
import { RoomNotices, type RoomNotice } from "./RoomNotices";
import { TranslationPanel } from "./TranslationPanel";
import { useLangAttribute } from "./useLangAttribute";
import { useTranslatedCaptions } from "./useTranslatedCaptions";
import { useTranslationRouting } from "./useTranslationRouting";
import { VideoGrid } from "./VideoGrid";

type Panel = "translation" | "details" | null;

const RECONNECTED_NOTICE_MS = 3000;
const DEVICE_NOTICE_MS = 8000;

/**
 * 會議室（LiveKit 的真實參與者）。
 * - 遠端參與者排成格子；翻譯 Agent 是隱藏的參與者，不顯示格子。
 * - 有遠端參與者時自己的畫面在右下角；只有自己時，自己的畫面放大在中間（同 Meet）。
 * - 階段 3：「你偏好的語言」寫進 participant attributes 的 lang 並記在 localStorage；
 *   聽原聲還是 AI 譯音由 useTranslationRouting 照「語言規則」決定（RoomAudioRenderer 在
 *   MeetingClient，只播訂閱的聲音）；講者格子顯示「翻譯自Z」或「無法翻譯」；?debug=1 顯示除錯面板。
 * - 階段 4：選了語言時底部是真的翻譯字幕（useTranslatedCaptions，只跟著 AI 譯音出現）；
 *   「翻譯自Z」的 Z 改用 Live Translate 偵測到的原文語言。
 */
export function Room({
  code,
  meetingUrl,
  initialMicOn,
  initialCamOn,
  readyCardOpen,
  onCloseReadyCard,
  onLeave,
}: {
  code: string;
  meetingUrl: string;
  /** 進房後要不要開麥克風／鏡頭（會前預覽或離開前的選擇）。 */
  initialMicOn: boolean;
  initialCamOn: boolean;
  readyCardOpen: boolean;
  onCloseReadyCard: () => void;
  onLeave: (media: { micOn: boolean; camOn: boolean }) => void;
}) {
  const room = useRoomContext();
  const { localParticipant } = useLocalParticipant();
  const remoteParticipants = useRemoteParticipants();
  const people = useMemo(
    () => remoteParticipants.filter((participant) => !participant.isAgent),
    [remoteParticipants],
  );

  // 「你偏好的語言」：進會議時套用記住的語言（預設原文），改選時存回 localStorage。
  // （只在這個畫面出現時讀一次，別的分頁改語言不會影響這場會議。）
  const [lang, setLang] = useState<PreferredLang>(loadPreferredLang);
  const changeLang = (next: PreferredLang) => {
    setLang(next);
    savePreferredLang(next);
  };
  useLangAttribute(lang);
  const routing = useTranslationRouting(lang);
  const captions = useTranslatedCaptions(lang, routing);
  const translationChips = useMemo(() => {
    const chips = new Map<string, TranslationChipState>();
    for (const [identity, route] of routing.speakers) {
      const chip = translationChipFor(route.mode, captions.sourceLangs.get(identity));
      if (chip) chips.set(identity, chip);
    }
    return chips;
  }, [routing, captions.sourceLangs]);
  const debug = useDebugMode();

  const [panel, setPanel] = useState<Panel>(null);
  const translationOn = lang !== NATIVE_LANG;

  // ── 麥克風、鏡頭（LiveKit 的 useTrackToggle：進房時依會前預覽的選擇開啟）──
  const [deviceNotice, setDeviceNotice] = useState<RoomNotice | null>(null);
  const deviceNoticeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(deviceNoticeTimer.current), []);

  const showDeviceError = useCallback((kind: MediaKind, error: Error) => {
    const denied = classifyMediaError(error) === "denied";
    const text =
      kind === "audio"
        ? denied
          ? strings.notice.micDenied
          : strings.notice.micFailed
        : denied
          ? strings.notice.cameraDenied
          : strings.notice.cameraFailed;
    setDeviceNotice({ id: `device-${kind}`, text });
    clearTimeout(deviceNoticeTimer.current);
    deviceNoticeTimer.current = setTimeout(() => setDeviceNotice(null), DEVICE_NOTICE_MS);
  }, []);

  const mic = useTrackToggle({
    source: Track.Source.Microphone,
    initialState: initialMicOn,
    onDeviceError: (error) => showDeviceError("audio", error),
  });
  const cam = useTrackToggle({
    source: Track.Source.Camera,
    initialState: initialCamOn,
    onDeviceError: (error) => showDeviceError("video", error),
  });

  // ── 斷線重連的提示：LiveKit 正在重新連線，或瀏覽器回報網路斷了（LiveKit 約 15 秒後才會發現）──
  const connectionState = useConnectionState(room);
  const online = useOnlineStatus();
  const reconnecting =
    !online ||
    connectionState === ConnectionState.Reconnecting ||
    connectionState === ConnectionState.SignalReconnecting;
  const [justReconnected, setJustReconnected] = useState(false);

  useEffect(() => {
    let previous = room.state;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onStateChanged = (state: ConnectionState) => {
      const wasReconnecting =
        previous === ConnectionState.Reconnecting ||
        previous === ConnectionState.SignalReconnecting;
      previous = state;
      if (wasReconnecting && state === ConnectionState.Connected) {
        setJustReconnected(true);
        clearTimeout(timer);
        timer = setTimeout(() => setJustReconnected(false), RECONNECTED_NOTICE_MS);
      } else if (state !== ConnectionState.Connected) {
        setJustReconnected(false);
      }
    };
    room.on(RoomEvent.ConnectionStateChanged, onStateChanged);
    return () => {
      room.off(RoomEvent.ConnectionStateChanged, onStateChanged);
      clearTimeout(timer);
    };
  }, [room]);

  // ── 瀏覽器擋下自動播放時，讓使用者按一下就能聽到聲音（取代範例的 StartAudio）──
  const { canPlayAudio, startAudio } = useAudioPlayback(room);

  const notices: RoomNotice[] = [];
  if (reconnecting) notices.push({ id: "reconnecting", text: strings.notice.reconnecting, busy: true });
  else if (justReconnected) notices.push({ id: "reconnected", text: strings.notice.reconnected });
  if (!canPlayAudio) {
    notices.push({
      id: "audio-blocked",
      text: strings.notice.audioBlocked,
      action: { label: strings.notice.playAudio, onClick: () => void startAudio() },
    });
  }
  if (deviceNotice) notices.push(deviceNotice);

  const togglePanel = (next: Exclude<Panel, null>) =>
    setPanel((current) => (current === next ? null : next));

  const alone = people.length === 0;

  return (
    <div className="fixed inset-0 flex flex-col overflow-hidden bg-room text-on-dark [--focus-ring:var(--color-active)]">
      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="relative min-h-0 flex-1 p-4">
            <VideoGrid
              participants={alone ? [localParticipant] : people}
              translationChips={translationChips}
            />
            {!alone && <SelfView participant={localParticipant} className="absolute right-4 bottom-4" />}
          </div>
          {translationOn && <CaptionsArea segments={captions.segments} />}
        </div>

        {panel === "translation" && (
          <TranslationPanel lang={lang} onChangeLang={changeLang} onClose={() => setPanel(null)} />
        )}
        {panel === "details" && (
          <DetailsPanel meetingUrl={meetingUrl} onClose={() => setPanel(null)} />
        )}
      </div>

      <ControlBar
        code={code}
        micOn={mic.enabled}
        camOn={cam.enabled}
        micPending={mic.pending}
        camPending={cam.pending}
        translationOn={translationOn}
        translationPanelOpen={panel === "translation"}
        detailsOpen={panel === "details"}
        onToggleMic={() => void mic.toggle()}
        onToggleCam={() => void cam.toggle()}
        onToggleTranslation={() => togglePanel("translation")}
        onToggleDetails={() => togglePanel("details")}
        onLeave={() => onLeave({ micOn: mic.enabled, camOn: cam.enabled })}
      />

      <RoomNotices notices={notices} />
      {readyCardOpen && <ReadyCard meetingUrl={meetingUrl} onClose={onCloseReadyCard} />}
      {debug && (
        <DebugPanel myLang={lang} me={localParticipant} people={people} routing={routing} />
      )}
    </div>
  );
}
