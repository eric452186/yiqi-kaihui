import { describe, expect, it } from "vitest";
import { buildDeviceOptions, pickSelectedDevice } from "./devices";

const labels = { kind: "麥克風", permissionNeeded: "需要權限", noDevice: "找不到裝置" };

describe("buildDeviceOptions", () => {
  it("有權限：列出每個裝置的名稱", () => {
    expect(
      buildDeviceOptions(
        [
          { deviceId: "default", label: "預設 - MacBook Pro 麥克風" },
          { deviceId: "a1", label: "MacBook Pro 麥克風" },
          { deviceId: "b2", label: "AirPods Pro" },
        ],
        labels,
      ),
    ).toEqual([
      { value: "default", label: "預設 - MacBook Pro 麥克風" },
      { value: "a1", label: "MacBook Pro 麥克風" },
      { value: "b2", label: "AirPods Pro" },
    ]);
  });

  it("還沒有權限（沒有 ID 或名稱）：顯示「需要權限」", () => {
    expect(buildDeviceOptions([{ deviceId: "", label: "" }], labels)).toEqual([
      { value: "", label: "需要權限" },
    ]);
    expect(buildDeviceOptions([{ deviceId: "x", label: "" }], labels)).toEqual([
      { value: "", label: "需要權限" },
    ]);
  });

  it("沒有任何裝置：顯示「找不到裝置」", () => {
    expect(buildDeviceOptions([], labels)).toEqual([{ value: "", label: "找不到裝置" }]);
  });

  it("重複的 ID 只列一次；沒名稱的裝置用編號", () => {
    expect(
      buildDeviceOptions(
        [
          { deviceId: "a", label: "USB 麥克風" },
          { deviceId: "a", label: "USB 麥克風" },
          { deviceId: "b", label: "" },
        ],
        labels,
      ),
    ).toEqual([
      { value: "a", label: "USB 麥克風" },
      { value: "b", label: "麥克風 2" },
    ]);
  });
});

describe("pickSelectedDevice", () => {
  const options = [
    { value: "default", label: "預設" },
    { value: "a1", label: "內建" },
    { value: "b2", label: "外接" },
  ];

  it("使用者選過的裝置還在：選它", () => {
    expect(pickSelectedDevice(options, "b2", "a1")).toBe("b2");
  });

  it("選過的裝置拔掉了：改成正在使用的裝置", () => {
    expect(pickSelectedDevice(options, "gone", "a1")).toBe("a1");
  });

  it("沒選過也不知道正在用哪個：系統預設，沒有預設就第一個", () => {
    expect(pickSelectedDevice(options, "")).toBe("default");
    expect(pickSelectedDevice(options.slice(1), "")).toBe("a1");
    expect(pickSelectedDevice([], "")).toBe("");
  });
});
