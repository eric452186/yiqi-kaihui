import { describe, expect, it } from "vitest";
import { cleanDeviceLabel, deviceNoticeText } from "./deviceRecovery";

describe("麥克風／鏡頭被拔掉的提示", () => {
  it("裝置名稱拿掉系統預設的前綴", () => {
    expect(cleanDeviceLabel("Default - MacBook Pro Microphone (Built-in)")).toBe(
      "MacBook Pro Microphone (Built-in)",
    );
    expect(cleanDeviceLabel("預設 - 外接麥克風")).toBe("外接麥克風");
    expect(cleanDeviceLabel("  USB Camera  ")).toBe("USB Camera");
    expect(cleanDeviceLabel(undefined)).toBe("");
  });

  it("改用別的裝置、找不到裝置、接回來後重新開啟", () => {
    expect(deviceNoticeText("audio", "switched", "Default - MacBook Pro 麥克風")).toBe(
      "麥克風已中斷連線，改用「MacBook Pro 麥克風」",
    );
    expect(deviceNoticeText("audio", "missing")).toBe("找不到麥克風，接上後會自動開啟");
    expect(deviceNoticeText("audio", "restored", "USB 麥克風")).toBe("麥克風已重新開啟（USB 麥克風）");
    expect(deviceNoticeText("video", "switched", "FaceTime HD Camera")).toBe(
      "鏡頭已中斷連線，改用「FaceTime HD Camera」",
    );
    expect(deviceNoticeText("video", "missing")).toBe("找不到鏡頭，接上後會自動開啟");
  });

  it("瀏覽器沒給裝置名稱時用一般說法", () => {
    expect(deviceNoticeText("audio", "switched", "")).toBe("麥克風已中斷連線，已改用其他麥克風");
    expect(deviceNoticeText("video", "restored", "")).toBe("鏡頭已重新開啟");
  });
});
