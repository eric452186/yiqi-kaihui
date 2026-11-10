import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  serverExternalPackages: ["@livekit/rtc-node", "ws"],
  // 開發時左下角的 Next.js 小圖示會蓋住會議室底部列的「時間｜會議代碼」；錯誤畫面仍會照常顯示。
  devIndicators: false,
};

export default nextConfig;
