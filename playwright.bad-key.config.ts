import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

/**
 * 金鑰錯誤驗收（`pnpm test:bad-key`）：會暫時改動 translator/.env.local 的 Gemini 金鑰
 * （先備份、測完一定還原並比對），所以不放在一般的 `pnpm test:web` 裡。
 */
export default defineConfig({
  ...base,
  testDir: "tests/manual",
});
