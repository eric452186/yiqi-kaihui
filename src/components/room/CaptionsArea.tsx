"use client";

import { useEffect, useRef } from "react";
import { Avatar } from "@/components/ui/Avatar";
import { captionSpeakerLabel, type CaptionSegment } from "@/lib/captions";
import { strings } from "@/lib/strings";

/**
 * 字幕區（我的 lang 不是原文時才出現）：視訊區往上縮，字幕在底部（參考 ref-08、ref-09）。
 * 每段＝頭像（名字首字＋顏色，和視訊格子同一個顏色）、名字列「名字（原文語言：Z）」、字幕；
 * 段落由 useTranslatedCaptions 提供（最多最近 3 段），有新字幕就自動捲到最下面。
 */
export function CaptionsArea({ segments }: { segments: readonly CaptionSegment[] }) {
  const scrollRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const element = scrollRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [segments]);

  return (
    <section
      ref={scrollRef}
      aria-label={strings.captions.region}
      aria-live="polite"
      data-testid="captions-area"
      className="scrollbar-thin h-[26vh] max-h-72 min-h-40 shrink-0 overflow-y-auto px-6"
    >
      <div className="mx-auto flex min-h-full max-w-[880px] flex-col justify-end gap-3 py-2">
        {segments.map((segment) => (
          <div
            key={segment.id}
            data-testid="caption-segment"
            data-segment-id={segment.id}
            data-speaker-identity={segment.speakerIdentity}
            data-source-lang={segment.sourceLang ?? ""}
            data-final={segment.final ? "true" : "false"}
            className="flex items-start gap-4"
          >
            <Avatar name={segment.speakerName} size={36} />
            <div className="min-w-0">
              <p data-testid="caption-speaker" className="text-sm leading-5 text-on-dark-variant">
                {captionSpeakerLabel(segment.speakerName, segment.sourceLang)}
              </p>
              <p data-testid="caption-text" className="mt-0.5 text-[22px] leading-8 text-white">
                {segment.text}
              </p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
