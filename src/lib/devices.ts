/**
 * 會前預覽三個裝置選單的選項（麥克風、喇叭、鏡頭）。
 * 瀏覽器在取得權限前不給裝置名稱，這時只顯示一個「需要權限」的選項。
 */

export interface DeviceOption {
  /** deviceId；空字串＝瀏覽器預設。 */
  value: string;
  label: string;
}

export interface DeviceInfoLike {
  deviceId: string;
  label: string;
}

export interface DeviceOptionLabels {
  /** 這類裝置的名稱，例如「麥克風」（瀏覽器沒給名稱的裝置用「麥克風 2」）。 */
  kind: string;
  permissionNeeded: string;
  noDevice: string;
}

export function buildDeviceOptions(
  devices: readonly DeviceInfoLike[],
  labels: DeviceOptionLabels,
): DeviceOption[] {
  const usable = devices.filter((device) => device.deviceId);
  if (usable.length === 0) {
    // 沒有權限時，Chrome 只回傳一個沒有 ID 和名稱的裝置。
    const label = devices.length > 0 ? labels.permissionNeeded : labels.noDevice;
    return [{ value: "", label }];
  }
  if (usable.every((device) => !device.label)) {
    return [{ value: "", label: labels.permissionNeeded }];
  }
  const seen = new Set<string>();
  const options: DeviceOption[] = [];
  for (const device of usable) {
    if (seen.has(device.deviceId)) continue;
    seen.add(device.deviceId);
    options.push({
      value: device.deviceId,
      label: device.label || `${labels.kind} ${options.length + 1}`,
    });
  }
  return options;
}

/**
 * 選單目前要顯示哪一個：使用者選過且還接著的裝置 → 正在使用的裝置 → 系統預設 → 第一個。
 */
export function pickSelectedDevice(
  options: readonly DeviceOption[],
  preferredId: string,
  activeId?: string,
): string {
  const has = (id: string | undefined) => !!id && options.some((option) => option.value === id);
  if (has(preferredId)) return preferredId;
  if (has(activeId)) return activeId!;
  if (has("default")) return "default";
  return options[0]?.value ?? "";
}
