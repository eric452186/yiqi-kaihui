"use client";

import { useEffect, useRef } from "react";
import { Avatar } from "@/components/ui/Avatar";
import { strings } from "@/lib/strings";
import { getSourceLanguageLabel } from "@/lib/translationLanguages";
import type { CaptionSegment } from "./fakeData";

/**
 * 字幕區（我的 lang 不是原文時才出現）：視訊區往上縮，字幕在底部。
 * 每段＝頭像、名字列「名字（原文語言：Z）」、字幕；最多最近 3 段，自動捲到最新。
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
      className="scrollbar-thin h-[26vh] max-h-72 min-h-40 shrink-0 overflow-y-auto px-6"
    >
      <div className="mx-auto flex min-h-full max-w-[880px] flex-col justify-end gap-3 py-2">
        {segments.map((segment) => {
          const source = getSourceLanguageLabel(segment.sourceLang);
          return (
            <div key={segment.id} className="flex items-start gap-4">
              <Avatar name={segment.speakerName} seed={segment.speakerId} size={36} />
              <div className="min-w-0">
                <p className="text-sm leading-5 text-on-dark-variant">
                  {source
                    ? strings.captions.speakerWithSource(segment.speakerName, source)
                    : segment.speakerName}
                </p>
                <p className="mt-0.5 text-[22px] leading-8 text-white">{segment.text}</p>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
