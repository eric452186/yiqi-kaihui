import type { Metadata } from "next";
import { JetBrains_Mono, Manrope, Noto_Sans_TC, Noto_Serif_TC } from "next/font/google";
import { strings } from "@/lib/strings";
import "./globals.css";

// 介面的根 layout。字型由 next/font 在建置時下載、和網站一起提供（瀏覽器不會另外連到字型網站）；
// 圖示是寫在頁面裡的 SVG（src/components/ui/Icon.tsx），不載入圖示字型。

// 內文的英數字
const manrope = Manrope({
  subsets: ["latin"],
  variable: "--font-manrope",
  display: "swap",
});

// 會議代碼、時間、連結
const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

// 中文字只在需要時依 unicode-range 載入，不預先下載。
const notoSansTC = Noto_Sans_TC({
  variable: "--font-noto-tc",
  display: "swap",
  preload: false,
});

// 標題用的襯線體
const notoSerifTC = Noto_Serif_TC({
  variable: "--font-noto-serif-tc",
  display: "swap",
  preload: false,
});

export const metadata: Metadata = {
  title: strings.app.name,
  description: strings.app.description,
};

export default function MainLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="zh-Hant-TW"
      className={`${manrope.variable} ${jetbrainsMono.variable} ${notoSansTC.variable} ${notoSerifTC.variable}`}
    >
      <body className="bg-paper text-ink antialiased">{children}</body>
    </html>
  );
}
