import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// 前端單元測試：只測 src/ 裡的純函式（CLAUDE.md 工作規則 6）。
export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
  },
});
