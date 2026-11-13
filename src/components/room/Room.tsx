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
import { ConnectionState, RoomEvent, Track, type Room as LiveKitRoom } from "livekit-client";
import { NATIVE_LANG } from "@/lib/config";
import { deviceNoticeText, type DeviceKind } from "@/lib/deviceRecovery";
import { useDebugMode, useOnlineStatus } from "@/lib/hooks";
import {
  translationChipFor,
  translationSourceLang,
  type TranslationChipState,
} from "@/lib/listening";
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
import { RoomHeader } from "./RoomHeader";
import { RoomNotices, type RoomNotice } from "./RoomNotices";
import { TranslationPanel } from "./TranslationPanel";
import { useDeviceRecovery, type DeviceRecoveryEvent } from "./useDeviceRecovery";
import { useLangAttribute } from "./useLangAttribute";
import { useWebRtcDown } from "./useNetworkHealth";
import { useTranslatedCaptions } from "./useTranslatedCaptions";
import { useTranslatedVoiceActivity } from "./useTranslatedVoiceActivity";
import { useTranslationRouting } from "./useTranslationRouting";
import { useTranslatorRecovery } from "./useTranslatorRecovery";
import { VideoGrid } from "./VideoGrid";

type Panel = "translation" | "details" | null;

const RECONNECTED_NOTICE_MS = 3000;
const DEVICE_NOTICE_MS = 8000;

/**
 * 會議室（LiveKit 的真實參與者）。
 * - 版面（2026-11-14「墨紙」風格）：左邊是主畫面（上方細列、視訊區、字幕區、底部浮動工具列），
 *   右邊是打開時才出現、從上到下一整條的側邊面板。
 * - 遠端參與者排成格子；翻譯 Agent 是隱藏的參與者，不顯示格子。
 * - 有遠端參與者時自己的畫面在右下角；只有自己時，自己的畫面放大在中間。
 * - 階段 3：「你偏好的語言」寫進 participant attributes 的 lang 並記在 localStorage；
 *   聽原聲還是 AI 譯音由 useTranslationRouting 照「語言規則」決定（RoomAudioRenderer 在
 *   MeetingClient，只播訂閱的聲音）；講者格子顯示「翻譯自Z」或「無法翻譯」；?debug=1 顯示除錯面板。
 * - 階段 4：選了語言時底部是真的翻譯字幕（useTranslatedCaptions，只跟著 AI 譯音出現）；
 *   「翻譯自Z」的 Z 改用 Live Translate 偵測到的原文語言。
 * - 階段 5：斷線／網路中斷／分頁被凍結時「連線中斷，正在重新連線…」，恢復後「已重新連線」；
 *   麥克風／鏡頭被拔掉的提示與自動恢復；翻譯 Agent 不見時自動叫回；Esc 關閉面板。
 * - 階段 5 親自驗收後：「翻譯自Z」的 Z 改用講者自己選的語言（選原文才用偵測）；正在聽某人的
 *   AI 譯音時，譯音有聲音他的格子也亮框。
 */
export function Room({
  code,
  meetingUrl,
  initialMicOn,
  initialCamOn,
  readyCardOpen,
  interrupted = false,
  rejoined = false,
  onCloseReadyCard,
  onLeave,
  onMediaChange,
  onRequestTranslator,
}: {
  code: string;
  meetingUrl: string;
  /** 進房後要不要開麥克風／鏡頭（會前預覽或離開前的選擇）。 */
  initialMicOn: boolean;
  initialCamOn: boolean;
  readyCardOpen: boolean;
  /** 瀏覽器在分頁被凍結時斷了線，正在重新加入（MeetingClient）。 */
  interrupted?: boolean;
  /** 這是重新加入後的會議室：先顯示「已重新連線」。 */
  rejoined?: boolean;
  onCloseReadyCard: () => void;
  onLeave: (media: { micOn: boolean; camOn: boolean }) => void;
  /** 麥克風／鏡頭開關改變（連線中才回報；重新加入時沿用）。 */
  onMediaChange?: (media: { micOn: boolean; camOn: boolean }) => void;
  /** 請伺服器把翻譯 Agent 叫回這場會議。 */
  onRequestTranslator?: () => Promise<void>;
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
      // 「翻譯自Z」：講者自己選了語言就用它；選原文時才用偵測到的語言（字幕帶來的）。
      const source = translationSourceLang(route.lang, captions.sourceLangs.get(identity));
      const chip = translationChipFor(route.mode, source);
      if (chip) chips.set(identity, chip);
    }
    return chips;
  }, [routing, captions.sourceLangs]);
  // 正在聽某人的 AI 譯音時，譯音有聲音他的格子就亮框（講者關鏡頭時 LiveKit 不會告訴我他在說話）。
  const translatedVoices = useTranslatedVoiceActivity(routing);
  const debug = useDebugMode();

  const [panel, setPanel] = useState<Panel>(null);
  const translationOn = lang !== NATIVE_LANG;

  // ── 裝置提示（打不開、被拔掉、改用別的裝置、接回來後重新開啟）：每種裝置一則 ──
  const [deviceNotices, setDeviceNotices] = useState<Partial<Record<MediaKind, RoomNotice>>>({});
  const deviceNoticeTimers = useRef<Partial<Record<MediaKind, ReturnType<typeof setTimeout>>>>({});
  useEffect(() => {
    const timers = deviceNoticeTimers.current;
    return () => {
      for (const timer of Object.values(timers)) clearTimeout(timer);
    };
  }, []);

  /** 顯示一則裝置提示；durationMs＝null 時一直顯示到被取代或清掉。 */
  const showDeviceNotice = useCallback((kind: MediaKind, text: string | null, durationMs: number | null) => {
    clearTimeout(deviceNoticeTimers.current[kind]);
    setDeviceNotices((current) => ({
      ...current,
      [kind]: text === null ? undefined : { id: `device-${kind}`, text },
    }));
    if (text !== null && durationMs !== null) {
      deviceNoticeTimers.current[kind] = setTimeout(
        () => setDeviceNotices((current) => ({ ...current, [kind]: undefined })),
        durationMs,
      );
    }
  }, []);

  const showDeviceError = useCallback(
    (kind: MediaKind, error: Error) => {
      const denied = classifyMediaError(error) === "denied";
      const text =
        kind === "audio"
          ? denied
            ? strings.notice.micDenied
            : strings.notice.micFailed
          : denied
            ? strings.notice.cameraDenied
            : strings.notice.cameraFailed;
      showDeviceNotice(kind, text, DEVICE_NOTICE_MS);
    },
    [showDeviceNotice],
  );

  const onDeviceRecovery = useCallback(
    (event: DeviceRecoveryEvent) => {
      const kind: DeviceKind = event.kind;
      if (event.type === "cleared") showDeviceNotice(kind, null, null);
      else
        showDeviceNotice(
          kind,
          deviceNoticeText(kind, event.type, event.deviceLabel),
          event.type === "missing" ? null : DEVICE_NOTICE_MS,
        );
    },
    [showDeviceNotice],
  );
  useDeviceRecovery(room, onDeviceRecovery);

  // ── 麥克風、鏡頭（LiveKit 的 useTrackToggle：進房時依會前預覽的選擇開啟）──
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

  // ── 斷線重連的提示：LiveKit 正在重新連線、瀏覽器回報網路斷了、WebRTC 連線持續斷線，
  //    或分頁被凍結後正在重新加入（LiveKit 自己要約 15 秒才會發現網路斷了）──
  const connectionState = useConnectionState(room);
  const online = useOnlineStatus();
  const webRtcDown = useWebRtcDown(room);
  const livekitReconnecting =
    connectionState === ConnectionState.Reconnecting ||
    connectionState === ConnectionState.SignalReconnecting;
  const reconnecting = interrupted || !online || livekitReconnecting || webRtcDown;
  const connected = connectionState === ConnectionState.Connected && !interrupted;
  const [justReconnected, setJustReconnected] = useState(rejoined);

  useEffect(() => {
    let previous = room.state;
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (rejoined) timer = setTimeout(() => setJustReconnected(false), RECONNECTED_NOTICE_MS);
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
  }, [room, rejoined]);

  // 重新加入時沿用離開前的麥克風／鏡頭狀態（斷線中的狀態不算：斷線時 LiveKit 會把裝置關掉）。
  useEffect(() => {
    if (connectionState === ConnectionState.Connected && !interrupted) {
      onMediaChange?.({ micOn: mic.enabled, camOn: cam.enabled });
    }
  }, [connectionState, interrupted, mic.enabled, cam.enabled, onMediaChange]);

  // ── 翻譯 Agent 不在房間太久：請伺服器把它叫回來（期間照規則播原聲＋「無法翻譯」）──
  const requestTranslator = useCallback(
    () => onRequestTranslator?.() ?? Promise.resolve(),
    [onRequestTranslator],
  );
  useTranslatorRecovery(routing.agentPresent, connected, requestTranslator);

  // ── 瀏覽器擋下自動播放時，讓使用者按一下就能聽到聲音（取代範例的 StartAudio）──
  const { canPlayAudio, startAudio } = useAudioPlayback(room);

  const notices: RoomNotice[] = [];
  if (reconnecting) notices.push({ id: "reconnecting", text: strings.notice.reconnecting, busy: true });
  else if (justReconnected) notices.push({ id: "reconnected", text: strings.notice.reconnected });
  if (!canPlayAudio && !interrupted) {
    notices.push({
      id: "audio-blocked",
      text: strings.notice.audioBlocked,
      action: { label: strings.notice.playAudio, onClick: () => void startAudio() },
    });
  }
  for (const notice of [deviceNotices.audio, deviceNotices.video]) {
    if (notice) notices.push(notice);
  }

  // ── 側邊面板：同時只開一個；Esc 或關閉鈕關閉後，焦點回到打開它的按鈕 ──
  const translationButtonRef = useRef<HTMLButtonElement>(null);
  const detailsButtonRef = useRef<HTMLButtonElement>(null);
  const togglePanel = (next: Exclude<Panel, null>) =>
    setPanel((current) => (current === next ? null : next));
  const closePanel = useCallback(() => {
    const button = panel === "details" ? detailsButtonRef.current : translationButtonRef.current;
    setPanel(null);
    button?.focus();
  }, [panel]);

  useEffect(() => {
    if (!panel) return;
    const onKeyDown = (event: KeyboardEvent) => {
      // 下拉選單開著時，它自己處理 Esc（先關選單）並停止事件傳遞。
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      closePanel();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [panel, closePanel]);

  // ── 除錯（只有 ?debug=1）：讓端對端測試能拿到 LiveKit 的 Room（模擬重連、拔麥克風、量音量）──
  useEffect(() => {
    if (!debug) return;
    const target = window as unknown as { __yiqiDebug?: { room: LiveKitRoom } };
    target.__yiqiDebug = { room };
    return () => {
      if (target.__yiqiDebug?.room === room) delete target.__yiqiDebug;
    };
  }, [debug, room]);

  const alone = people.length === 0;

  return (
    <div className="fixed inset-0 flex overflow-hidden bg-room text-cream [--focus-ring:var(--color-honey)]">
      {/* 主畫面：提示、準備就緒卡片、除錯面板都疊在這一欄上（不會跑到側邊面板底下） */}
      <div className="relative flex min-w-0 flex-1 flex-col">
        <RoomHeader code={code} />
        <div className="relative min-h-0 flex-1 px-3 pb-1">
          <VideoGrid
            participants={alone ? [localParticipant] : people}
            translationChips={translationChips}
            translatedVoices={translatedVoices}
          />
          {!alone && <SelfView participant={localParticipant} className="absolute right-6 bottom-4" />}
        </div>
        {translationOn && <CaptionsArea segments={captions.segments} />}

        <ControlBar
          micOn={mic.enabled}
          camOn={cam.enabled}
          micPending={mic.pending}
          camPending={cam.pending}
          translationOn={translationOn}
          translationPanelOpen={panel === "translation"}
          detailsOpen={panel === "details"}
          translationButtonRef={translationButtonRef}
          detailsButtonRef={detailsButtonRef}
          onToggleMic={() => void mic.toggle()}
          onToggleCam={() => void cam.toggle()}
          onToggleTranslation={() => togglePanel("translation")}
          onToggleDetails={() => togglePanel("details")}
          onLeave={() => onLeave({ micOn: mic.enabled, camOn: cam.enabled })}
        />

        <RoomNotices notices={notices} aboveCaptions={translationOn} />
        {readyCardOpen && <ReadyCard meetingUrl={meetingUrl} onClose={onCloseReadyCard} />}
        {debug && (
          <DebugPanel myLang={lang} me={localParticipant} people={people} routing={routing} />
        )}
      </div>

      {panel === "translation" && (
        <TranslationPanel lang={lang} onChangeLang={changeLang} onClose={closePanel} />
      )}
      {panel === "details" && <DetailsPanel meetingUrl={meetingUrl} onClose={closePanel} />}
    </div>
  );
}
