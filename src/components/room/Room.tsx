"use client";

import { useMemo, useState } from "react";
import { NATIVE_LANG } from "@/lib/config";
import type { PreferredLang } from "@/lib/translationLanguages";
import { CaptionsArea } from "./CaptionsArea";
import { ControlBar } from "./ControlBar";
import { DetailsPanel } from "./DetailsPanel";
import { FAKE_PARTICIPANTS, fakeCaptionsFor } from "./fakeData";
import { ReadyCard } from "./ReadyCard";
import { SelfView } from "./SelfView";
import { TranslationPanel } from "./TranslationPanel";
import { VideoGrid } from "./VideoGrid";

type Panel = "translation" | "details" | null;

/** 會議室（階段 1：假資料 3 位參與者；語言只存在畫面狀態，階段 3 才接到 LiveKit）。 */
export function Room({
  code,
  displayName,
  micOn,
  camOn,
  meetingUrl,
  readyCardOpen,
  onToggleMic,
  onToggleCam,
  onCloseReadyCard,
  onLeave,
}: {
  code: string;
  displayName: string;
  micOn: boolean;
  camOn: boolean;
  meetingUrl: string;
  readyCardOpen: boolean;
  onToggleMic: () => void;
  onToggleCam: () => void;
  onCloseReadyCard: () => void;
  onLeave: () => void;
}) {
  const [lang, setLang] = useState<PreferredLang>(NATIVE_LANG);
  const [panel, setPanel] = useState<Panel>(null);
  const captions = useMemo(() => fakeCaptionsFor(lang), [lang]);
  const translationOn = lang !== NATIVE_LANG;

  const togglePanel = (next: Exclude<Panel, null>) =>
    setPanel((current) => (current === next ? null : next));

  return (
    <div className="fixed inset-0 flex flex-col overflow-hidden bg-room text-on-dark [--focus-ring:var(--color-active)]">
      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="relative min-h-0 flex-1 p-4">
            <VideoGrid participants={FAKE_PARTICIPANTS} myLang={lang} />
            <SelfView
              name={displayName}
              micOn={micOn}
              camOn={camOn}
              className="absolute right-4 bottom-4"
            />
          </div>
          {translationOn && <CaptionsArea segments={captions} />}
        </div>

        {panel === "translation" && (
          <TranslationPanel lang={lang} onChangeLang={setLang} onClose={() => setPanel(null)} />
        )}
        {panel === "details" && (
          <DetailsPanel meetingUrl={meetingUrl} onClose={() => setPanel(null)} />
        )}
      </div>

      <ControlBar
        code={code}
        micOn={micOn}
        camOn={camOn}
        translationOn={translationOn}
        translationPanelOpen={panel === "translation"}
        detailsOpen={panel === "details"}
        onToggleMic={onToggleMic}
        onToggleCam={onToggleCam}
        onToggleTranslation={() => togglePanel("translation")}
        onToggleDetails={() => togglePanel("details")}
        onLeave={onLeave}
      />

      {readyCardOpen && <ReadyCard meetingUrl={meetingUrl} onClose={onCloseReadyCard} />}
    </div>
  );
}
