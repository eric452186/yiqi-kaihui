"use client";

import { computeGridLayout } from "@/lib/gridLayout";
import { useElementSize } from "@/lib/hooks";
import type { PreferredLang } from "@/lib/translationLanguages";
import { fakeTranslationLabel, type FakeParticipant } from "./fakeData";
import { ParticipantTile } from "./ParticipantTile";

const GAP = 8;

/** 遠端參與者的格子排列（自己的小畫面另外疊在右下）。 */
export function VideoGrid({
  participants,
  myLang,
}: {
  participants: readonly FakeParticipant[];
  myLang: PreferredLang;
}) {
  const [ref, size] = useElementSize<HTMLDivElement>();
  const layout = computeGridLayout(participants.length, size.width, size.height, GAP);

  return (
    <div ref={ref} className="flex h-full w-full items-center justify-center">
      {layout.tileWidth > 0 && (
        <div
          className="flex flex-wrap content-center justify-center"
          style={{
            gap: GAP,
            maxWidth: layout.columns * layout.tileWidth + (layout.columns - 1) * GAP,
          }}
        >
          {participants.map((participant) => (
            <ParticipantTile
              key={participant.id}
              id={participant.id}
              name={participant.name}
              width={layout.tileWidth}
              height={layout.tileHeight}
              speaking={participant.speaking}
              micOn={participant.micOn}
              translationLabel={fakeTranslationLabel(participant, myLang)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
