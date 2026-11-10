import { Avatar, avatarTileBackground } from "@/components/ui/Avatar";
import { Icon } from "@/components/ui/Icon";
import { strings } from "@/lib/strings";

/** 視訊格子：名字在左下、右上是「翻譯自Z」標籤與靜音圖示、說話中有亮框。 */
export function ParticipantTile({
  id,
  name,
  width,
  height,
  speaking,
  micOn,
  translationLabel,
}: {
  id: string;
  name: string;
  width: number;
  height: number;
  speaking: boolean;
  micOn: boolean;
  translationLabel: string | null;
}) {
  const avatarSize = Math.round(Math.min(160, Math.max(48, height * 0.34)));
  return (
    <div
      className="relative shrink-0 overflow-hidden rounded-xl"
      style={{ width, height, background: avatarTileBackground(id) }}
    >
      <div className="absolute inset-0 grid place-items-center">
        <Avatar name={name} seed={id} size={avatarSize} />
      </div>

      <div className="absolute top-3 right-3 flex items-center gap-2">
        {translationLabel && <TranslationChip label={translationLabel} />}
        {!micOn && <MutedBadge />}
      </div>

      <span className="absolute bottom-3 left-4 max-w-[calc(100%-2rem)] truncate text-sm font-medium text-white [text-shadow:0_1px_2px_rgb(0_0_0/0.6)]">
        {name}
      </span>

      {speaking && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-xl border-[3px] border-active"
        />
      )}
    </div>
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
      className={`grid size-8 place-items-center rounded-full bg-black/45 text-white ${className}`}
    >
      <Icon name="mic_off" size={18} />
    </span>
  );
}
