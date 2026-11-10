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
import { strings } from "@/lib/strings";

/**
 * 一位參與者的畫面（LiveKit 的真實資料）：鏡頭畫面或頭像、名字在左下、
 * 右上是「翻譯自Z」標籤與靜音圖示、說話中有亮框。自己的畫面左右鏡像（跟照鏡子一樣）。
 */
function useTileState(participant: Participant) {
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
    speaking: speaking && !micMuted,
  };
}

export function ParticipantTile({
  participant,
  width,
  height,
  translationLabel = null,
}: {
  participant: Participant;
  width: number;
  height: number;
  translationLabel?: string | null;
}) {
  const { displayName, camera, micOn, speaking } = useTileState(participant);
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
        {translationLabel && <TranslationChip label={translationLabel} />}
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

/** 講者標籤，例如「翻譯自中文」（對應影片的 Translating from English）。 */
export function TranslationChip({ label }: { label: string }) {
  return (
    <span className="flex h-8 items-center gap-2 rounded-full bg-chip pr-3 pl-1 text-sm whitespace-nowrap text-on-dark shadow-[0_1px_3px_rgb(0_0_0/0.4)]">
      <span className="grid size-6 place-items-center rounded-full bg-primary text-white">
        <Icon name="translate" size={16} />
      </span>
      {label}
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
