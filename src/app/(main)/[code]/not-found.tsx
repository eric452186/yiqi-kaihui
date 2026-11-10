import Link from "next/link";
import { strings } from "@/lib/strings";

/** 網址的會議代碼格式不對時顯示。 */
export default function InvalidMeeting() {
  return (
    <main className="flex min-h-dvh flex-col items-center px-6 pt-[24vh] text-center">
      <h1 className="text-[36px] leading-[44px] text-on-surface">{strings.invalidMeeting.title}</h1>
      <p className="mt-4 max-w-md text-base text-balance break-keep text-on-surface-variant">
        {strings.invalidMeeting.body}
      </p>
      <Link
        href="/"
        className="state-layer focus-ring mt-8 flex h-12 items-center rounded-full bg-primary px-6 text-base font-medium text-on-primary"
      >
        {strings.invalidMeeting.returnHome}
      </Link>
    </main>
  );
}
