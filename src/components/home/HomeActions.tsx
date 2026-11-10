"use client";

import { useId, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/ui/Icon";
import { generateMeetingCode, parseMeetingInput } from "@/lib/meetingCode";
import { markAsHost } from "@/lib/storage";
import { strings } from "@/lib/strings";

/** 首頁的「發起會議」、代碼欄位與「加入」。 */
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
    <div className="mt-10">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <button
          type="button"
          onClick={startMeeting}
          className="state-layer focus-ring flex h-12 items-center gap-2 rounded-full bg-primary pr-6 pl-4 text-base font-medium text-on-primary transition-shadow hover:shadow-md"
        >
          <Icon name="video_call" />
          {strings.home.newMeeting}
        </button>

        <form onSubmit={join} className="flex items-center gap-2">
          <label
            className={`flex h-12 w-[280px] items-center gap-3 rounded-xl border px-4 focus-within:border-primary focus-within:shadow-[inset_0_0_0_1px_var(--color-primary)] ${
              invalid ? "border-error" : "border-outline"
            }`}
          >
            <Icon name="keyboard" className="text-on-surface-variant" />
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
              className="min-w-0 flex-1 bg-transparent text-base text-on-surface outline-none placeholder:text-on-surface-variant"
            />
          </label>
          <button
            type="submit"
            disabled={!input.trim()}
            className="state-layer focus-ring h-12 rounded-full px-4 text-base font-medium text-primary disabled:text-on-surface/38"
          >
            {strings.home.join}
          </button>
        </form>
      </div>

      {invalid && (
        <p id={errorId} role="alert" className="mt-3 text-sm break-keep text-error">
          {strings.home.invalidCode}
        </p>
      )}
    </div>
  );
}
