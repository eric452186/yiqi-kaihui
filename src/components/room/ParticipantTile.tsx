"use client";

import {
  useIsMuted,
  useIsSpeaking,
  useParticipantInfo,
  useParticipantTracks,
  VideoTrack,
} from "@livekit/components-react";
import { Track, type Participant } from "livekit-client";
import { Avatar, avatarTileBackground } from "@/components/ui/Avatar";
import { Icon } from "@/components/ui/Icon";
import type { TranslationChipState } from "@/lib/listening";
import { strings } from "@/lib/strings";

/**
 * 一位參與者的畫面（LiveKit 的真實資料）：鏡頭畫面或頭像、名字在左下、
 * 右上是「翻譯自Z」標籤與靜音圖示、說話中有亮框。自己的畫面左右鏡像（跟照鏡子一樣）。
 *
 * 亮框＝LiveKit 說他正在說話（而且沒靜音），或我正在聽的他的 AI 譯音現在有聲音
 * （translatedVoiceActive：聽譯音時不訂閱講者原聲，講者又關鏡頭的話 LiveKit 不會告訴我他在說話）。
 */
function useTileState(participant: Participant, translatedVoiceActive = false) {
  const { name, identity } = useParticipantInfo({ participant });
  const [camera] = useParticipantTracks([Track.Source.Camera], participant.identity);
  const cameraMuted = useIsMuted({ participant, source: Track.Source.Camera });
  const micMuted = useIsMuted({ participant, source: Track.Source.Microphone });
  const speaking = useIsSpeaking(participant);

  const displayName = name || identity || "";
  const showVideo = !!camera?.publication.track && !cameraMuted;
  return {
    displayName,
    camera: showVideo ? camera : undefined,
    micOn: !micMuted,
    speaking: (speaking && !micMuted) || translatedVoiceActive,
  };
}

export function ParticipantTile({
  participant,
  width,
  height,
  translationChip = null,
  translatedVoiceActive = false,
}: {
  participant: Participant;
  width: number;
  height: number;
  /** 右上的「翻譯自Z」／「翻譯中」／「無法翻譯」標籤（聽音規則決定）。 */
  translationChip?: TranslationChipState | null;
  /** 我正在聽的他的 AI 譯音現在有聲音（亮框）。 */
  translatedVoiceActive?: boolean;
}) {
  const { displayName, camera, micOn, speaking } = useTileState(participant, translatedVoiceActive);
  const avatarSize = Math.round(Math.min(160, Math.max(48, height * 0.34)));

  return (
    <div
      data-testid="participant-tile"
      data-participant-name={displayName}
      data-local={participant.isLocal ? "" : undefined}
      data-speaking={speaking ? "" : undefined}
      className="relative shrink-0 overflow-hidden rounded-xl"
      style={{ width, height, background: avatarTileBackground(displayName) }}
    >
      {camera ? (
        <VideoTrack
          trackRef={camera}
          className={`absolute inset-0 size-full object-cover ${participant.isLocal ? "-scale-x-100" : ""}`}
        />
      ) : (
        <div className="absolute inset-0 grid place-items-center">
          <Avatar name={displayName} size={avatarSize} />
        </div>
      )}

      <div className="absolute top-3 right-3 flex items-center gap-2">
        {translationChip && <TranslationChip chip={translationChip} />}
        {!micOn && <MutedBadge />}
      </div>

      <span className="absolute bottom-3 left-4 max-w-[calc(100%-2rem)] truncate text-sm font-medium text-white [text-shadow:0_1px_2px_rgb(0_0_0/0.6)]">
        {displayName}
      </span>

      {speaking && <SpeakingRing />}
    </div>
  );
}

/** 自己的小畫面（右下）：有遠端參與者時才出現。 */
export function SelfView({
  participant,
  className = "",
}: {
  participant: Participant;
  className?: string;
}) {
  const { displayName, camera, micOn, speaking } = useTileState(participant);

  return (
    <div
      data-testid="self-view"
      data-speaking={speaking ? "" : undefined}
      className={`aspect-video w-[clamp(200px,15vw,300px)] overflow-hidden rounded-xl shadow-[0_4px_16px_rgb(0_0_0/0.5)] ${className}`}
      style={{ background: avatarTileBackground(displayName) }}
    >
      {camera ? (
        <VideoTrack trackRef={camera} className="absolute inset-0 size-full -scale-x-100 object-cover" />
      ) : (
        <div className="absolute inset-0 grid place-items-center">
          <Avatar name={displayName} size={56} />
        </div>
      )}
      {!micOn && <MutedBadge className="absolute top-2 right-2" />}
      <span className="absolute bottom-2 left-3 max-w-[calc(100%-1.5rem)] truncate text-sm font-medium text-white [text-shadow:0_1px_2px_rgb(0_0_0/0.6)]">
        {displayName}
      </span>
      {speaking && <SpeakingRing />}
    </div>
  );
}

function SpeakingRing() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 rounded-xl border-[3px] border-active"
    />
  );
}

/**
 * 講者標籤：正在播他的 AI 譯音時「翻譯自中文」（對應影片的 Translating from English），
 * 備援時「無法翻譯」（圖示改成和關閉中的麥克風一樣的淺紅底）。
 */
export function TranslationChip({ chip }: { chip: TranslationChipState }) {
  const unavailable = chip.state === "unavailable";
  return (
    <span
      data-testid="translation-chip"
      data-state={chip.state}
      className="flex h-8 items-center gap-2 rounded-full bg-chip pr-3 pl-1 text-sm whitespace-nowrap text-on-dark shadow-[0_1px_3px_rgb(0_0_0/0.4)]"
    >
      <span
        className={`grid size-6 place-items-center rounded-full ${
          unavailable ? "bg-off text-on-off" : "bg-primary text-white"
        }`}
      >
        <Icon name="translate" size={16} />
      </span>
      {chip.label}
    </span>
  );
}

export function MutedBadge({ className = "" }: { className?: string }) {
  return (
    <span
      role="img"
      aria-label={strings.room.micMuted}
      data-testid="muted-badge"
      className={`grid size-8 place-items-center rounded-full bg-black/45 text-white ${className}`}
    >
      <Icon name="mic_off" size={18} />
    </span>
  );
}
