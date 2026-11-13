"use client";

import type { Participant } from "livekit-client";
import { strings } from "@/lib/strings";
import type { PreferredLang } from "@/lib/translationLanguages";
import type { SpeakerRoute, TranslationRouting } from "./useTranslationRouting";

/**
 * 除錯面板（網址加 ?debug=1 才出現；開發用，不算功能）：每個人的 lang，
 * 以及我聽每位講者的是原聲還是哪條 tx 音軌、目前實際訂閱的聲音。不擋滑鼠操作。
 */
export function DebugPanel({
  myLang,
  me,
  people,
  routing,
}: {
  myLang: PreferredLang;
  me: Participant;
  people: readonly Participant[];
  routing: TranslationRouting;
}) {
  const nameOf = (identity: string) =>
    people.find((participant) => participant.identity === identity)?.name || identity;

  const subscribed = routing.subscribedAudio
    .map((audio) => ({
      id: audio.ownerIsAgent ? audio.trackName : `mic:${audio.ownerIdentity}`,
      label: audio.ownerIsAgent ? audio.trackName : strings.debug.micTrack(nameOf(audio.ownerIdentity)),
    }))
    .sort((a, b) => a.id.localeCompare(b.id));

  return (
    <aside
      data-testid="debug-panel"
      data-agent-present={routing.agentPresent ? "true" : "false"}
      data-subscribed-audio={subscribed.map((audio) => audio.id).join(",")}
      className="pointer-events-none absolute top-14 left-3 z-50 max-w-[min(640px,calc(100%-1.5rem))] rounded-xl bg-black/80 px-3 py-2 font-mono text-xs leading-5 break-all text-white"
    >
      <p className="font-bold">{strings.debug.title}</p>
      <p>
        {strings.debug.me}：{me.name || me.identity}｜lang={myLang}
      </p>
      <p>
        {strings.debug.agent}：
        {routing.agentPresent ? strings.debug.agentPresent : strings.debug.agentAbsent}
      </p>
      <ul>
        {people.map((participant) => {
          const route = routing.speakers.get(participant.identity);
          return (
            <li
              key={participant.identity}
              data-testid="debug-speaker"
              data-identity={participant.identity}
              data-lang={route?.lang ?? ""}
              data-listening={route?.mode ?? ""}
              data-track={route?.trackName ?? ""}
            >
              {participant.name || participant.identity}｜lang={route?.lang || strings.debug.langUnset}｜
              {strings.debug.hearing}：{hearingLabel(route)}
            </li>
          );
        })}
      </ul>
      <p>
        {strings.debug.subscribedAudio}：
        {subscribed.length > 0
          ? subscribed.map((audio) => audio.label).join("、")
          : strings.debug.nothing}
      </p>
    </aside>
  );
}

function hearingLabel(route: SpeakerRoute | undefined): string {
  if (!route) return strings.debug.nothing;
  if (route.mode === "translation") return route.trackName ?? "";
  return strings.debug.modes[route.mode];
}
