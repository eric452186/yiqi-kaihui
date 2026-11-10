import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { MeetingClient } from "@/components/meeting/MeetingClient";
import { isValidMeetingCode, parseMeetingInput } from "@/lib/meetingCode";
import { strings } from "@/lib/strings";

type Props = { params: Promise<{ code: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { code } = await params;
  return isValidMeetingCode(code) ? { title: strings.app.meetingTitle(code) } : {};
}

/** /abc-defg-hij：會前預覽、會議室、離開頁。代碼大寫或少了連字號時導到標準格式。 */
export default async function MeetingPage({ params }: Props) {
  const { code } = await params;
  if (!isValidMeetingCode(code)) {
    const normalized = parseMeetingInput(safeDecode(code));
    if (normalized) redirect(`/${normalized}`);
    notFound();
  }
  return <MeetingClient code={code} />;
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
