import { defineConfig } from "@playwright/test";
import { writeSpeechLikeWav } from "./tests/e2e/fakeAudio";

/**
 * 端對端測試（tests/e2e）：用這台電腦的 Google Chrome 加上假鏡頭／假麥克風，
 * 自動測兩個人進同一場會議。會連到真的 LiveKit Cloud，需要根目錄 .env.local。
 * 執行：pnpm test:e2e（網站沒在跑時會自動用 pnpm run dev 啟動網站＋翻譯 Agent）。
 */
const fakeAudioFile = writeSpeechLikeWav();

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 180_000,
  expect: { timeout: 20_000 },
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: "http://localhost:3000",
    channel: "chrome",
    headless: true,
    viewport: { width: 1280, height: 800 },
    locale: "zh-TW",
    permissions: ["camera", "microphone", "clipboard-read", "clipboard-write"],
    launchOptions: {
      args: [
        // 自動允許鏡頭／麥克風權限、用假的鏡頭（2 個）與麥克風。
        "--use-fake-ui-for-media-stream",
        "--use-fake-device-for-media-stream=device-count=2",
        `--use-file-for-fake-audio-capture=${fakeAudioFile}`,
      ],
    },
    trace: "retain-on-failure",
  },
  webServer: {
    command: "pnpm run dev",
    url: "http://localhost:3000",
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
