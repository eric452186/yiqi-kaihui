"use client";

import type { Ref } from "react";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Tooltip } from "@/components/ui/Tooltip";
import { strings } from "@/lib/strings";

/**
 * 工具列：會議室底部置中的浮動工具列，由左到右是麥克風、鏡頭、翻譯、退出通話、會議詳細資料
 * （鍵盤 Tab 的順序也是這樣）。時間與會議代碼在上方細列（RoomHeader）。
 * 規格外的按鈕（表情、舉手、分享畫面、聊天…）不做。每個按鈕都有滑鼠提示文字（Tooltip，文字同按鈕名稱）。
 */
export function ControlBar({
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
  return (
    <footer className="flex h-20 shrink-0 items-center justify-center px-3">
      <div className="flex items-center gap-2 rounded-[20px] border border-line-dark bg-panel p-2 shadow-[0_12px_32px_rgb(0_0_0/0.45)] max-sm:gap-1.5">
        <ControlButton
          label={micOn ? strings.room.turnOffMic : strings.room.turnOnMic}
          icon={micOn ? "mic" : "mic-off"}
          variant={micOn ? "default" : "off"}
          pending={micPending}
          onClick={onToggleMic}
        />
        <ControlButton
          label={camOn ? strings.room.turnOffCamera : strings.room.turnOnCamera}
          icon={camOn ? "camera" : "camera-off"}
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

        <Divider />
        <Tooltip label={strings.room.leave}>
          <button
            type="button"
            aria-label={strings.room.leave}
            onClick={onLeave}
            className="state-layer focus-ring flex h-12 items-center gap-2 rounded-[14px] bg-seal px-4 text-on-seal max-sm:px-3"
          >
            <Icon name="leave" />
            <span className="text-sm font-semibold whitespace-nowrap max-sm:hidden">
              {strings.room.leave}
            </span>
          </button>
        </Tooltip>
        <Divider />

        <Tooltip label={strings.room.details}>
          <button
            ref={detailsButtonRef}
            type="button"
            aria-label={strings.room.details}
            aria-expanded={detailsOpen}
            onClick={onToggleDetails}
            className={`state-layer focus-ring grid size-12 place-items-center rounded-[14px] transition-colors duration-200 ${
              detailsOpen ? "bg-cream/10 text-honey" : "text-cream-soft"
            }`}
          >
            <Icon name="info" />
          </button>
        </Tooltip>
      </div>
    </footer>
  );
}

function Divider() {
  return <span aria-hidden="true" className="h-6 w-px shrink-0 bg-line-dark" />;
}

const VARIANTS = {
  // 一般：比工具列亮一階的深色方塊
  default: "bg-raised text-cream",
  // 麥克風／鏡頭關閉中：深紅底、淺朱紅圖示
  off: "bg-off text-on-off",
  // 翻譯開啟中：蜂蜜黃底
  active: "bg-honey text-on-honey",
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
        className={`state-layer focus-ring grid size-12 place-items-center rounded-[14px] transition-colors duration-200 aria-busy:cursor-progress ${VARIANTS[variant]}`}
      >
        <Icon name={icon} />
      </button>
    </Tooltip>
  );
}
