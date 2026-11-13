import { avatarColor, avatarInitial } from "@/lib/avatar";

/** 頭像（圓角方形）：名字首字＋固定顏色。seed 預設用名字（之後可改用 identity）。 */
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
      className={`grid shrink-0 place-items-center rounded-[30%] leading-none font-semibold text-white select-none ${className}`}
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

/** 鏡頭關閉時的格子底色：頭像顏色調暗（混進會議室面板的墨色）。 */
export function avatarTileBackground(seed: string): string {
  return `color-mix(in srgb, ${avatarColor(seed)} 30%, #1d1a17)`;
}
