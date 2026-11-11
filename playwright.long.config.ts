import { mkdirSync } from "node:fs";
import path from "node:path";
import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

/**
 * 30 分鐘長測（`pnpm test:long`；`LONG_TEST_MINUTES=5 pnpm test:long` 可以先試跑 5 分鐘）。
 * 自己啟動網站＋翻譯 Agent，並請 Agent 把統計寫進 test-results/long/agent-metrics.jsonl，
 * 所以開始前要先停掉正在跑的 pnpm run dev（同一個資料夾只能有一個開發伺服器）。
 * 報告寫在 docs/long-test-report.md。
 */
export const LONG_RESULTS_DIR = path.resolve("test-results/long");
mkdirSync(LONG_RESULTS_DIR, { recursive: true });

export default defineConfig({
  ...base,
  testDir: "tests/long",
  // 統計檔放在 test-results/long，不要讓 Playwright 在開始時清掉（它預設清 outputDir）。
  outputDir: "test-results/long-artifacts",
  timeout: 90 * 60_000,
  webServer: {
    command: "pnpm run dev",
    url: "http://localhost:3000",
    reuseExistingServer: false,
    timeout: 180_000,
    env: { TRANSLATOR_METRICS_FILE: path.join(LONG_RESULTS_DIR, "agent-metrics.jsonl") },
  },
});
