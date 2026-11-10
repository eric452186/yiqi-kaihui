import { notFound } from "next/navigation";

// 其他對不到的網址（例如 /a/b）一律顯示中文的「請檢查會議代碼」（[code]/not-found.tsx），
// 不出現 Next.js 預設的英文 404 頁。
export default function UnknownPage() {
  notFound();
}
