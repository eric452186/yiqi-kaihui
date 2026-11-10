import { avatarColor, avatarInitial } from "@/lib/avatar";

/** 圓形頭像：名字首字＋固定顏色。seed 預設用名字（之後可改用 identity）。 */
export function Avatar({
  name,
  seed,
  size,
  className = "",
}: {
  name: string;
  seed?: string;
  size: number;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={`grid shrink-0 place-items-center rounded-full leading-none font-medium text-white select-none ${className}`}
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.45),
        backgroundColor: avatarColor(seed ?? name),
      }}
    >
      {avatarInitial(name)}
    </span>
  );
}

/** 鏡頭關閉時的格子底色：頭像顏色調暗。 */
export function avatarTileBackground(seed: string): string {
  return `color-mix(in srgb, ${avatarColor(seed)} 32%, #1e1f20)`;
}
