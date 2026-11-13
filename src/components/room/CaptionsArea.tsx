"use client";

import { useEffect, useRef } from "react";
import { Avatar } from "@/components/ui/Avatar";
import { captionSpeakerLabel, type CaptionSegment } from "@/lib/captions";
import { strings } from "@/lib/strings";

/**
 * 字幕區（我的 lang 不是原文時才出現）：視訊區往上縮，字幕在底部。
 * 每段＝頭像（名字首字＋顏色，和視訊格子同一個顏色）、名字列「名字（原文語言：Z）」、字幕；
 * 最新的一段左邊是蜂蜜黃的線，較舊的變淡。段落由 useTranslatedCaptions 提供（最多最近 3 段），
 * 有新字幕就自動捲到最下面。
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
      className="scrollbar-thin h-[26vh] max-h-72 min-h-40 shrink-0 overflow-y-auto px-6 [mask-image:linear-gradient(to_bottom,transparent,black_26px)]"
    >
      <div className="mx-auto flex min-h-full max-w-[860px] flex-col justify-end gap-3.5 py-3">
        {segments.map((segment, index) => {
          const latest = index === segments.length - 1;
          return (
            <div
              key={segment.id}
              data-testid="caption-segment"
              data-segment-id={segment.id}
              data-speaker-identity={segment.speakerIdentity}
              data-source-lang={segment.sourceLang ?? ""}
              data-final={segment.final ? "true" : "false"}
              className={`border-l-[3px] pl-4 transition-[border-color,opacity] duration-300 ${
                latest ? "border-honey" : "border-line-dark opacity-65"
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Avatar name={segment.speakerName} size={22} />
                <p
                  data-testid="caption-speaker"
                  className="min-w-0 truncate text-[13px] leading-5 font-medium text-cream-soft"
                >
                  {captionSpeakerLabel(segment.speakerName, segment.sourceLang)}
                </p>
              </div>
              <p data-testid="caption-text" className="mt-1 text-[22px] leading-8 text-cream">
                {segment.text}
              </p>
            </div>
          );
        })}
      </div>
    </section>
  );
}
