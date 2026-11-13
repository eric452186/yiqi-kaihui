import { HomeActions } from "@/components/home/HomeActions";
import { HomeClock } from "@/components/home/HomeClock";

/**
 * 首頁：畫面正中間只有「發起會議」與「輸入會議代碼或連結」（＋「加入」），右上角是目前時間。
 * （2026-11-14 使用者要求：logo、大標題、副標、插圖與說明都拿掉。）
 */
export default function HomePage() {
  return (
    <div className="paper-grid relative flex min-h-dvh flex-col">
      {/* 時間浮在右上角、不佔位置，下面的內容才會在整個畫面的正中間 */}
      <header className="absolute inset-x-0 top-0 flex h-[72px] items-center justify-end px-6 sm:px-10">
        <HomeClock />
      </header>

      <main className="flex flex-1 items-center justify-center px-6 py-24 sm:px-10">
        <HomeActions />
      </main>
    </div>
  );
}
