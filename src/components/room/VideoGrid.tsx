"use client";

import type { Participant } from "livekit-client";
import { computeGridLayout } from "@/lib/gridLayout";
import { useElementSize } from "@/lib/hooks";
import type { TranslationChipState } from "@/lib/listening";
import { ParticipantTile } from "./ParticipantTile";

const GAP = 10;

/**
 * 視訊格子排列：人數改變時自動重新計算（每格 16:9、盡量大）。
 * 只有 1 格時填滿整個區域（1 位遠端參與者時的大畫面；只有自己在會議裡時是自己的畫面）。
 */
export function VideoGrid({
  participants,
  translationChips,
  translatedVoices,
}: {
  participants: readonly Participant[];
  /** 每個人格子右上的翻譯標籤（key＝identity；沒有就不顯示）。 */
  translationChips?: ReadonlyMap<string, TranslationChipState>;
  /** 我正在聽 AI 譯音、而且譯音現在有聲音的人（identity）：格子亮框。 */
  translatedVoices?: ReadonlySet<string>;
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
              key={participant.identity}
              participant={participant}
              width={layout.tileWidth}
              height={layout.tileHeight}
              translationChip={translationChips?.get(participant.identity) ?? null}
              translatedVoiceActive={translatedVoices?.has(participant.identity) ?? false}
            />
          ))}
        </div>
      )}
    </div>
  );
}
