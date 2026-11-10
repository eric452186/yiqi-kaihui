import { Avatar, avatarTileBackground } from "@/components/ui/Avatar";
import { MutedBadge } from "./ParticipantTile";

const SELF_SEED = "self";

/** 自己的小畫面（右下）。階段 1 鏡頭開啟時用灰色方塊代替畫面。 */
export function SelfView({
  name,
  micOn,
  camOn,
  className = "",
}: {
  name: string;
  micOn: boolean;
  camOn: boolean;
  className?: string;
}) {
  return (
    <div
      className={`aspect-video w-[clamp(200px,15vw,300px)] overflow-hidden rounded-xl shadow-[0_4px_16px_rgb(0_0_0/0.5)] ${
        camOn ? "bg-preview" : ""
      } ${className}`}
      style={camOn ? undefined : { background: avatarTileBackground(SELF_SEED) }}
    >
      {!camOn && (
        <div className="absolute inset-0 grid place-items-center">
          <Avatar name={name} seed={SELF_SEED} size={56} />
        </div>
      )}
      {!micOn && <MutedBadge className="absolute top-2 right-2" />}
      <span className="absolute bottom-2 left-3 max-w-[calc(100%-1.5rem)] truncate text-sm font-medium text-white [text-shadow:0_1px_2px_rgb(0_0_0/0.6)]">
        {name}
      </span>
    </div>
  );
}
