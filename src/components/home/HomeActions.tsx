"use client";

import { useId, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/ui/Icon";
import { generateMeetingCode, parseMeetingInput } from "@/lib/meetingCode";
import { markAsHost } from "@/lib/storage";
import { strings } from "@/lib/strings";

/** 首頁正中間的「發起會議」，以及下面一列的代碼欄位與「加入」。 */
export function HomeActions() {
  const router = useRouter();
  const [input, setInput] = useState("");
  const [invalid, setInvalid] = useState(false);
  const errorId = useId();

  function startMeeting() {
    const code = generateMeetingCode();
    markAsHost(code);
    router.push(`/${code}`);
  }

  function join(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = parseMeetingInput(input);
    if (!code) {
      setInvalid(true);
      return;
    }
    router.push(`/${code}`);
  }

  return (
    <div className="w-full max-w-[480px]">
      <button
        type="button"
        onClick={startMeeting}
        className="state-layer focus-ring stamp mx-auto flex h-14 items-center gap-3 rounded-2xl bg-ink pr-5 pl-7 text-lg font-semibold text-on-ink"
      >
        {strings.home.newMeeting}
        <Icon name="arrow-right" />
      </button>

      <form
        onSubmit={join}
        className={`mt-9 flex h-14 items-center gap-2 rounded-2xl border bg-card pr-2 pl-4 focus-within:shadow-[0_0_0_3px_rgb(28_26_23/0.1)] ${
          invalid ? "border-danger" : "border-line-strong focus-within:border-ink"
        }`}
      >
        <label className="flex h-full min-w-0 flex-1 items-center gap-3">
          <Icon name="link" className="text-ink-faint" />
          <input
            type="text"
            value={input}
            onChange={(event) => {
              setInput(event.target.value);
              setInvalid(false);
            }}
            placeholder={strings.home.codeInput}
            aria-label={strings.home.codeInput}
            aria-invalid={invalid}
            aria-describedby={invalid ? errorId : undefined}
            autoComplete="off"
            spellCheck={false}
            className="h-full min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-ink-faint"
          />
        </label>
        <button
          type="submit"
          disabled={!input.trim()}
          className="state-layer focus-ring h-10 shrink-0 rounded-xl border border-ink px-5 text-[15px] font-semibold text-ink disabled:border-line disabled:text-ink-faint"
        >
          {strings.home.join}
        </button>
      </form>

      {invalid && (
        <p id={errorId} role="alert" className="mt-3 text-center text-sm break-keep text-danger">
          {strings.home.invalidCode}
        </p>
      )}
    </div>
  );
}
