/**
 * 會前預覽的裝置選擇（記在 localStorage，下次自動套用）：
 * 麥克風／鏡頭開關，以及麥克風、喇叭、鏡頭三個裝置。
 * 裝置 ID 空字串＝沒選過，用瀏覽器的預設裝置。
 */

export interface MediaPrefs {
  micOn: boolean;
  camOn: boolean;
  micId: string;
  speakerId: string;
  camId: string;
}

export const DEFAULT_MEDIA_PREFS: MediaPrefs = {
  micOn: true,
  camOn: true,
  micId: "",
  speakerId: "",
  camId: "",
};

// 瀏覽器的 deviceId 是一串英數字（Chrome 是 64 字元的雜湊，也有 "default"）。
const MAX_DEVICE_ID_LENGTH = 256;

function readBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function readDeviceId(value: unknown): string {
  return typeof value === "string" && value.length <= MAX_DEVICE_ID_LENGTH ? value : "";
}

/** 把 localStorage 的內容轉成 MediaPrefs；壞掉或缺少的欄位用預設值。 */
export function parseMediaPrefs(raw: string | null): MediaPrefs {
  if (!raw) return DEFAULT_MEDIA_PREFS;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return DEFAULT_MEDIA_PREFS;
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) return DEFAULT_MEDIA_PREFS;
  const value = data as Record<string, unknown>;
  return {
    micOn: readBoolean(value.micOn, DEFAULT_MEDIA_PREFS.micOn),
    camOn: readBoolean(value.camOn, DEFAULT_MEDIA_PREFS.camOn),
    micId: readDeviceId(value.micId),
    speakerId: readDeviceId(value.speakerId),
    camId: readDeviceId(value.camId),
  };
}

export function serializeMediaPrefs(prefs: MediaPrefs): string {
  return JSON.stringify(prefs);
}
