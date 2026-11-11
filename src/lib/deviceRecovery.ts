import { strings } from "./strings";

/**
 * 會議中麥克風／鏡頭被拔掉（階段 5）：LiveKit 會自動改用預設裝置；完全沒有裝置時它把麥克風／鏡頭關掉。
 * useDeviceRecovery 依結果顯示提示，並在裝置接回來時自動重新開啟。這裡是提示文字與判斷（純函式）。
 */

export type DeviceKind = "audio" | "video";

/** switched＝已改用別的裝置；missing＝找不到裝置（先關掉，接上後自動開）；restored＝接上後已重新開啟。 */
export type DeviceNoticeType = "switched" | "missing" | "restored";

/** 一次裝置中斷後，多久內的「改用新裝置／被關掉」算是這次中斷的結果。 */
export const DEVICE_LOSS_WINDOW_MS = 10_000;

/**
 * 瀏覽器給的裝置名稱整理成提示要顯示的樣子：Chrome 的系統預設裝置會帶「Default - 」或
 * 「預設 - 」開頭，拿掉；沒有名稱時是空字串。
 */
export function cleanDeviceLabel(label: string | undefined | null): string {
  return (label ?? "").replace(/^(default|預設|默认|communications)\s*-\s*/i, "").trim();
}

export function deviceNoticeText(kind: DeviceKind, type: DeviceNoticeType, deviceLabel = ""): string {
  const device = cleanDeviceLabel(deviceLabel);
  const text = kind === "audio" ? strings.notice.mic : strings.notice.camera;
  switch (type) {
    case "switched":
      return text.switched(device);
    case "missing":
      return text.missing;
    case "restored":
      return text.restored(device);
  }
}
