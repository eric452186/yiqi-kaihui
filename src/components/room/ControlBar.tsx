"use client";

import { Icon, type IconName } from "@/components/ui/Icon";
import { useMinuteClock } from "@/lib/hooks";
import { strings } from "@/lib/strings";
import { formatTime } from "@/lib/time";

/**
 * 底部列：左「時間｜會議代碼」；中：麥克風、鏡頭、翻譯、掛斷；右：會議詳細資料。
 * 截圖裡其他按鈕（表情、舉手、分享畫面、聊天…）不在規格內，不做。
 */
export function ControlBar({
  code,
  micOn,
  camOn,
  translationOn,
  translationPanelOpen,
  detailsOpen,
  onToggleMic,
  onToggleCam,
  onToggleTranslation,
  onToggleDetails,
  onLeave,
}: {
  code: string;
  micOn: boolean;
  camOn: boolean;
  translationOn: boolean;
  translationPanelOpen: boolean;
  detailsOpen: boolean;
  onToggleMic: () => void;
  onToggleCam: () => void;
  onToggleTranslation: () => void;
  onToggleDetails: () => void;
  onLeave: () => void;
}) {
  const now = useMinuteClock();

  return (
    <footer className="grid h-20 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-4 px-6 max-sm:px-3">
      <div className="flex min-w-0 items-center text-base text-on-dark max-md:invisible">
        <span className="shrink-0">{now ? formatTime(now) : ""}</span>
        <span aria-hidden="true" className="mx-3 h-4 w-px shrink-0 bg-on-dark-variant/60" />
        <span className="truncate">{code}</span>
      </div>

      <div className="flex items-center gap-3">
        <ControlButton
          label={micOn ? strings.room.turnOffMic : strings.room.turnOnMic}
          icon={micOn ? "mic" : "mic_off"}
          variant={micOn ? "default" : "off"}
          onClick={onToggleMic}
        />
        <ControlButton
          label={camOn ? strings.room.turnOffCamera : strings.room.turnOnCamera}
          icon={camOn ? "videocam" : "videocam_off"}
          variant={camOn ? "default" : "off"}
          onClick={onToggleCam}
        />
        <ControlButton
          label={strings.room.translation}
          icon="translate"
          variant={translationOn ? "active" : "default"}
          expanded={translationPanelOpen}
          onClick={onToggleTranslation}
        />
        <button
          type="button"
          aria-label={strings.room.leave}
          title={strings.room.leave}
          onClick={onLeave}
          className="state-layer focus-ring grid h-12 w-[72px] place-items-center rounded-full bg-hangup text-white"
        >
          <Icon name="call_end" filled />
        </button>
      </div>

      <div className="flex justify-end">
        <button
          type="button"
          aria-label={strings.room.details}
          title={strings.room.details}
          aria-expanded={detailsOpen}
          onClick={onToggleDetails}
          className={`state-layer focus-ring grid size-12 place-items-center rounded-full ${
            detailsOpen ? "text-active" : "text-on-dark"
          }`}
        >
          <Icon name="info" filled={detailsOpen} />
        </button>
      </div>
    </footer>
  );
}

const VARIANTS = {
  // 一般：深灰圓形
  default: "w-12 rounded-full bg-control text-on-dark",
  // 麥克風／鏡頭關閉中：淺紅底、圓角方形（照影片）
  off: "w-14 rounded-xl bg-off text-on-off",
  // 翻譯開啟中：淺藍底、圓角方形（照影片的字幕按鈕）
  active: "w-14 rounded-xl bg-active text-on-active",
} as const;

function ControlButton({
  label,
  icon,
  variant,
  expanded,
  onClick,
}: {
  label: string;
  icon: IconName;
  variant: keyof typeof VARIANTS;
  expanded?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-expanded={expanded}
      onClick={onClick}
      className={`state-layer focus-ring grid h-12 place-items-center transition-[width,border-radius,background-color] duration-200 ${VARIANTS[variant]}`}
    >
      <Icon name={icon} />
    </button>
  );
}
