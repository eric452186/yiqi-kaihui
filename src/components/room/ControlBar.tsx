"use client";

import type { Ref } from "react";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Tooltip } from "@/components/ui/Tooltip";
import { useMinuteClock } from "@/lib/hooks";
import { strings } from "@/lib/strings";
import { formatTime } from "@/lib/time";

/**
 * 底部列：左「時間｜會議代碼」；中：麥克風、鏡頭、翻譯、掛斷；右：會議詳細資料。
 * 截圖裡其他按鈕（表情、舉手、分享畫面、聊天…）不在規格內，不做。
 * 每個按鈕都有滑鼠提示文字（Tooltip，文字同按鈕名稱）。
 */
export function ControlBar({
  code,
  micOn,
  camOn,
  micPending = false,
  camPending = false,
  translationOn,
  translationPanelOpen,
  detailsOpen,
  translationButtonRef,
  detailsButtonRef,
  onToggleMic,
  onToggleCam,
  onToggleTranslation,
  onToggleDetails,
  onLeave,
}: {
  code: string;
  micOn: boolean;
  camOn: boolean;
  /** 正在開關麥克風／鏡頭（等瀏覽器開啟裝置），這時按鈕暫停反應，避免連按。 */
  micPending?: boolean;
  camPending?: boolean;
  translationOn: boolean;
  translationPanelOpen: boolean;
  detailsOpen: boolean;
  /** 面板關閉（Esc 或關閉鈕）時焦點回到打開它的按鈕。 */
  translationButtonRef?: Ref<HTMLButtonElement>;
  detailsButtonRef?: Ref<HTMLButtonElement>;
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
          pending={micPending}
          onClick={onToggleMic}
        />
        <ControlButton
          label={camOn ? strings.room.turnOffCamera : strings.room.turnOnCamera}
          icon={camOn ? "videocam" : "videocam_off"}
          variant={camOn ? "default" : "off"}
          pending={camPending}
          onClick={onToggleCam}
        />
        <ControlButton
          ref={translationButtonRef}
          label={strings.room.translation}
          icon="translate"
          variant={translationOn ? "active" : "default"}
          expanded={translationPanelOpen}
          onClick={onToggleTranslation}
        />
        <Tooltip label={strings.room.leave}>
          <button
            type="button"
            aria-label={strings.room.leave}
            onClick={onLeave}
            className="state-layer focus-ring grid h-12 w-[72px] place-items-center rounded-full bg-hangup text-white"
          >
            <Icon name="call_end" filled />
          </button>
        </Tooltip>
      </div>

      <div className="flex justify-end">
        <Tooltip label={strings.room.details} align="end">
          <button
            ref={detailsButtonRef}
            type="button"
            aria-label={strings.room.details}
            aria-expanded={detailsOpen}
            onClick={onToggleDetails}
            className={`state-layer focus-ring grid size-12 place-items-center rounded-full ${
              detailsOpen ? "text-active" : "text-on-dark"
            }`}
          >
            <Icon name="info" filled={detailsOpen} />
          </button>
        </Tooltip>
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
  ref,
  label,
  icon,
  variant,
  expanded,
  pending = false,
  onClick,
}: {
  ref?: Ref<HTMLButtonElement>;
  label: string;
  icon: IconName;
  variant: keyof typeof VARIANTS;
  expanded?: boolean;
  pending?: boolean;
  onClick: () => void;
}) {
  return (
    <Tooltip label={label}>
      <button
        ref={ref}
        type="button"
        aria-label={label}
        aria-expanded={expanded}
        aria-busy={pending || undefined}
        data-variant={variant}
        onClick={pending ? undefined : onClick}
        className={`state-layer focus-ring grid h-12 place-items-center transition-[width,border-radius,background-color] duration-200 aria-busy:cursor-progress ${VARIANTS[variant]}`}
      >
        <Icon name={icon} />
      </button>
    </Tooltip>
  );
}
