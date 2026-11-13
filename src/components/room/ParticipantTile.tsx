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
 * 一位參與者的畫面（LiveKit 的真實資料）：鏡頭畫面或頭像、名字標籤在左下、
 * 右上是「翻譯自Z」標籤與靜音圖示、說話中有蜂蜜黃亮框。自己的畫面左右鏡像（跟照鏡子一樣）。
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

/** 格子左下的名字標籤（半透明深色底，蓋在鏡頭畫面上也看得清楚）。 */
const NAME_TAG =
  "truncate rounded-lg bg-black/55 px-2.5 py-1 text-sm leading-5 font-medium text-white backdrop-blur-sm";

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
      className="relative shrink-0 overflow-hidden rounded-[18px]"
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

      <span className={`absolute bottom-3 left-3 max-w-[calc(100%-1.5rem)] ${NAME_TAG}`}>
        {displayName}
      </span>

      {speaking && <SpeakingRing className="rounded-[18px]" />}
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
      className={`aspect-video w-[clamp(190px,15vw,290px)] overflow-hidden rounded-2xl shadow-[0_10px_28px_rgb(0_0_0/0.55)] ring-1 ring-white/15 ${className}`}
      style={{ background: avatarTileBackground(displayName) }}
    >
      {camera ? (
        <VideoTrack trackRef={camera} className="absolute inset-0 size-full -scale-x-100 object-cover" />
      ) : (
        <div className="absolute inset-0 grid place-items-center">
          <Avatar name={displayName} size={52} />
        </div>
      )}
      {!micOn && <MutedBadge className="absolute top-2 right-2" />}
      <span className={`absolute bottom-2 left-2 max-w-[calc(100%-1rem)] ${NAME_TAG}`}>
        {displayName}
      </span>
      {speaking && <SpeakingRing className="rounded-2xl" />}
    </div>
  );
}

function SpeakingRing({ className = "" }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 border-[3px] border-honey ${className}`}
    />
  );
}

/**
 * 講者標籤：正在播他的 AI 譯音時「翻譯自中文」（圖示是蜂蜜黃底），
 * 備援時「無法翻譯」（圖示改成和關閉中的麥克風一樣的深紅底）。
 */
export function TranslationChip({ chip }: { chip: TranslationChipState }) {
  const unavailable = chip.state === "unavailable";
  return (
    <span
      data-testid="translation-chip"
      data-state={chip.state}
      className="flex h-8 items-center gap-2 rounded-[10px] bg-black/60 pr-3 pl-1 text-sm whitespace-nowrap text-cream ring-1 ring-white/10 backdrop-blur-sm"
    >
      <span
        className={`grid size-6 place-items-center rounded-md ${
          unavailable ? "bg-off text-on-off" : "bg-honey text-on-honey"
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
      className={`grid size-8 place-items-center rounded-[10px] bg-off text-on-off ${className}`}
    >
      <Icon name="mic-off" size={18} />
    </span>
  );
}
