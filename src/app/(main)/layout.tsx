import type { Metadata } from "next";
import { Noto_Sans_TC, Roboto } from "next/font/google";
import { ICON_FONT_URL } from "@/components/ui/Icon";
import { strings } from "@/lib/strings";
import "./globals.css";

// 新介面的根 layout。範例原本的頁面（/session/...）有自己的根 layout，兩邊樣式不互相影響。

const roboto = Roboto({
  subsets: ["latin"],
  variable: "--font-roboto",
  display: "swap",
});

// 中文字只在需要時依 unicode-range 載入，不預先下載。
const notoSansTC = Noto_Sans_TC({
  variable: "--font-noto-tc",
  display: "swap",
  preload: false,
});

export const metadata: Metadata = {
  title: strings.app.name,
  description: strings.app.description,
};

export default function MainLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-Hant-TW" className={`${roboto.variable} ${notoSansTC.variable}`}>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link rel="stylesheet" href={ICON_FONT_URL} />
      </head>
      <body className="bg-surface text-on-surface antialiased">{children}</body>
    </html>
  );
}
