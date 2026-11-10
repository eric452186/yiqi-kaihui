"use client";

import { useId, useState, type FormEvent } from "react";
import { FAKE_DEVICES } from "@/components/room/fakeData";
import { Dropdown, type DropdownOption } from "@/components/ui/Dropdown";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Logo } from "@/components/ui/Logo";
import { useStoredDisplayName } from "@/lib/hooks";
import { saveDisplayName } from "@/lib/storage";
import { strings } from "@/lib/strings";

const MAX_NAME_LENGTH = 40;

/** 會前預覽：左邊預覽（階段 1 用灰色方塊）與裝置選單；右邊名字與「立即加入」。 */
export function PreJoin({
  micOn,
  camOn,
  onToggleMic,
  onToggleCam,
  onJoin,
}: {
  micOn: boolean;
  camOn: boolean;
  onToggleMic: () => void;
  onToggleCam: () => void;
  onJoin: (name: string) => void;
}) {
  const storedName = useStoredDisplayName();
  const [typedName, setTypedName] = useState<string | null>(null);
  const name = typedName ?? storedName ?? "";
  const canJoin = name.trim().length > 0;

  const [microphone, setMicrophone] = useState<string>(FAKE_DEVICES.microphones[0].value);
  const [speaker, setSpeaker] = useState<string>(FAKE_DEVICES.speakers[0].value);
  const [camera, setCamera] = useState<string>(FAKE_DEVICES.cameras[0].value);

  function changeName(value: string) {
    setTypedName(value);
    saveDisplayName(value);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    saveDisplayName(trimmed);
    onJoin(trimmed);
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-16 shrink-0 items-center px-4">
        <Logo />
      </header>

      <main className="flex flex-1 items-center justify-center px-6 pt-4 pb-16">
        <div className="flex w-full items-center justify-center gap-x-16 gap-y-10 max-lg:flex-col">
          <section className="flex w-full max-w-[680px] flex-col items-center 2xl:max-w-[880px]">
            <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-preview">
              {!camOn && (
                <div className="absolute inset-0 grid place-items-center bg-preview-off text-2xl text-white">
                  {strings.preJoin.cameraOff}
                </div>
              )}
              {name.trim() && (
                <span className="absolute top-4 left-4 max-w-[calc(100%-2rem)] truncate text-base font-medium text-white [text-shadow:0_1px_2px_rgb(0_0_0/0.5)]">
                  {name.trim()}
                </span>
              )}
              <div className="absolute inset-x-0 bottom-4 flex justify-center gap-6">
                <PreviewToggle
                  on={micOn}
                  onIcon="mic"
                  offIcon="mic_off"
                  label={micOn ? strings.preJoin.turnOffMic : strings.preJoin.turnOnMic}
                  onClick={onToggleMic}
                />
                <PreviewToggle
                  on={camOn}
                  onIcon="videocam"
                  offIcon="videocam_off"
                  label={camOn ? strings.preJoin.turnOffCamera : strings.preJoin.turnOnCamera}
                  onClick={onToggleCam}
                />
              </div>
            </div>

            <div className="mt-4 flex flex-wrap justify-center gap-3">
              <DevicePill
                icon="mic"
                kind={strings.preJoin.microphone}
                options={FAKE_DEVICES.microphones}
                value={microphone}
                onChange={setMicrophone}
              />
              <DevicePill
                icon="volume_up"
                kind={strings.preJoin.speaker}
                options={FAKE_DEVICES.speakers}
                value={speaker}
                onChange={setSpeaker}
              />
              <DevicePill
                icon="videocam"
                kind={strings.preJoin.camera}
                options={FAKE_DEVICES.cameras}
                value={camera}
                onChange={setCamera}
              />
            </div>
          </section>

          <section className="flex w-full max-w-[340px] shrink-0 flex-col items-center text-center">
            <h1 className="text-[28px] leading-9 text-on-surface">{strings.preJoin.title}</h1>
            <form onSubmit={submit} className="mt-7 flex w-full flex-col items-center">
              <NameField value={name} onChange={changeName} />
              <button
                type="submit"
                disabled={!canJoin}
                className="state-layer focus-ring mt-6 h-13 w-[240px] rounded-full bg-primary text-base font-medium text-on-primary disabled:bg-on-surface/12 disabled:text-on-surface/38"
              >
                {strings.preJoin.joinNow}
              </button>
            </form>
          </section>
        </div>
      </main>
    </div>
  );
}

function PreviewToggle({
  on,
  onIcon,
  offIcon,
  label,
  onClick,
}: {
  on: boolean;
  onIcon: IconName;
  offIcon: IconName;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`state-layer focus-ring grid size-14 place-items-center rounded-full text-white [--focus-ring:var(--color-active)] ${
        on ? "border border-white" : "bg-hangup"
      }`}
    >
      <Icon name={on ? onIcon : offIcon} />
    </button>
  );
}

function NameField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const id = useId();
  return (
    <div className="relative w-full max-w-[300px]">
      <input
        id={id}
        type="text"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder=" "
        required
        maxLength={MAX_NAME_LENGTH}
        autoComplete="name"
        className="peer h-14 w-full rounded-[4px] border border-outline bg-transparent px-4 text-base text-on-surface outline-none hover:border-on-surface focus:border-primary focus:shadow-[inset_0_0_0_1px_var(--color-primary)]"
      />
      <label
        htmlFor={id}
        className="pointer-events-none absolute top-0 left-3 -translate-y-1/2 bg-surface px-1 text-xs leading-4 text-on-surface-variant transition-all peer-placeholder-shown:top-1/2 peer-placeholder-shown:text-base peer-focus:top-0 peer-focus:text-xs peer-focus:text-primary"
      >
        {strings.preJoin.nameLabel}
      </label>
    </div>
  );
}

function DevicePill<T extends string>({
  icon,
  kind,
  options,
  value,
  onChange,
}: {
  icon: IconName;
  kind: string;
  options: readonly DropdownOption<T>[];
  value: T;
  onChange: (value: T) => void;
}) {
  const selected = options.find((option) => option.value === value) ?? options[0];
  return (
    <Dropdown
      options={options}
      value={value}
      onChange={onChange}
      menuLabel={kind}
      triggerLabel={strings.preJoin.deviceLabel(kind, selected?.label ?? "")}
      triggerClassName="state-layer focus-ring flex h-8 w-[168px] items-center gap-1.5 rounded-full border border-outline-variant pr-1 pl-3 text-sm text-on-surface-variant aria-expanded:bg-selected-light"
      renderTrigger={({ selected: current }) => (
        <>
          <Icon name={icon} size={20} />
          <span className="min-w-0 flex-1 truncate text-left">{current?.label}</span>
          <Icon name="arrow_drop_down" size={20} />
        </>
      )}
      menuClassName="overflow-y-auto rounded-lg bg-surface py-2 shadow-[0_2px_6px_2px_rgb(0_0_0/0.15),0_1px_2px_rgb(0_0_0/0.3)] outline-none"
      optionClassName="flex h-12 items-center px-4 text-sm text-on-surface not-aria-selected:data-active:bg-on-surface/8 aria-selected:bg-selected-light"
      menuMinWidth={280}
    />
  );
}
