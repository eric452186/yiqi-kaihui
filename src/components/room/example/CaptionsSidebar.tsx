"use client";

// 範例原本的字幕側欄（從已刪除的 src/app/session/[id]/room/ 搬來，只留著參考它
// 讀 lk.translation 文字串流與分段的寫法）。它的樣式隨範例頁面刪除了，沒有任何畫面使用它；
// 階段 4 把字幕接到新介面的 CaptionsArea 後刪除。
// 階段 3：範例的語言清單（languages.ts）刪除了，標題改用新的語言名稱，其他沒改。

import { useEffect, useMemo, useRef } from "react";
import {
  useRemoteParticipants,
  useTextStream,
} from "@livekit/components-react";
import { strings } from "@/lib/strings";
import { isPreferredLang } from "@/lib/translationLanguages";

const TRANSLATION_TOPIC = "lk.translation";

export default function CaptionsSidebar({
  open,
  onClose,
  myLang,
  peerLangs,
}: {
  open: boolean;
  onClose: () => void;
  myLang: string;
  peerLangs: Map<string, string | undefined>;
}) {
  const { textStreams } = useTextStream(TRANSLATION_TOPIC);
  const remotes = useRemoteParticipants();
  const bodyRef = useRef<HTMLDivElement | null>(null);

  // Map identity -> display name
  const names = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of remotes) {
      map.set(p.identity, p.name || p.identity);
    }
    return map;
  }, [remotes]);

  // Each TextStream is one append from the agent. Group chunks into one entry
  // per *utterance*: append chunks from the same speaker into the entry that's
  // currently "open" for that speaker, and seal it when the agent sends a
  // `final="true"` boundary marker (one is emitted on every Gemini
  // `turnComplete`). The next non-final chunk from the same speaker then
  // starts a fresh entry — one utterance per line.
  const entries = useMemo(() => {
    const matching = textStreams
      .filter((s) => s.streamInfo.attributes?.target_lang === myLang)
      .sort((a, b) => a.streamInfo.timestamp - b.streamInfo.timestamp);

    type Entry = {
      key: string;
      sourceIdentity: string;
      text: string;
      sourceLang: string | undefined;
    };
    const out: Entry[] = [];
    const openIdxBySource = new Map<string, number>();

    for (const s of matching) {
      const source =
        s.streamInfo.attributes?.source_identity ?? s.participantInfo.identity;
      const isFinal = s.streamInfo.attributes?.final === "true";
      const text = s.text.trim();

      // Final markers carry empty text from the agent, but defensively flush
      // any text into the open entry before sealing the utterance.
      if (isFinal) {
        if (text) {
          const idx = openIdxBySource.get(source);
          if (idx !== undefined) {
            out[idx].text = `${out[idx].text} ${text}`.trim();
          } else {
            out.push({
              key: s.streamInfo.id,
              sourceIdentity: source,
              text,
              sourceLang: peerLangs.get(source),
            });
          }
        }
        openIdxBySource.delete(source);
        continue;
      }

      if (!text) continue;

      const openIdx = openIdxBySource.get(source);
      if (openIdx !== undefined) {
        out[openIdx].text = `${out[openIdx].text} ${text}`.trim();
      } else {
        out.push({
          key: s.streamInfo.id,
          sourceIdentity: source,
          text,
          sourceLang: peerLangs.get(source),
        });
        openIdxBySource.set(source, out.length - 1);
      }
    }
    return out;
  }, [textStreams, myLang, peerLangs]);

  // Auto-scroll on new entries.
  useEffect(() => {
    if (!open || !bodyRef.current) return;
    bodyRef.current.scrollTop = bodyRef.current.scrollHeight;
  }, [entries, open]);

  const myLangLabel = isPreferredLang(myLang) ? strings.languages[myLang] : null;

  return (
    <aside
      className={`captions${open ? " open" : ""}`}
      aria-hidden={!open}
    >
      {/* Inner has a fixed width so the outer can animate its width 0 -> 380px
          without the content reflowing / squishing along the way. */}
      <div className="captions-inner">
        <div className="captions-header">
          <span>
            Captions {myLangLabel && `· ${myLangLabel}`}
          </span>
          <button
            className="captions-close"
            onClick={onClose}
            aria-label="Close captions"
          >
            Close
          </button>
        </div>
        <div ref={bodyRef} className="captions-body">
          {entries.length === 0 ? (
            <div className="captions-empty">
              No captions yet. Translation transcripts will appear here as
              people speak.
            </div>
          ) : (
            entries.map((entry) => (
              <div className="captions-entry" key={entry.key}>
                <div className="captions-speaker">
                  <span className="captions-speaker-name">
                    {names.get(entry.sourceIdentity) ?? entry.sourceIdentity}
                  </span>
                  {entry.sourceLang && (
                    <span className="captions-speaker-lang">
                      {entry.sourceLang} → {myLang}
                    </span>
                  )}
                </div>
                <p className="captions-text">{entry.text}</p>
              </div>
            ))
          )}
        </div>
      </div>
    </aside>
  );
}
