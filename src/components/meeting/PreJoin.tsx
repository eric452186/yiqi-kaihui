"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { facingModeFromLocalTrack, type LocalVideoTrack } from "livekit-client";
import { Dropdown, type DropdownOption } from "@/components/ui/Dropdown";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Logo } from "@/components/ui/Logo";
import { Tooltip } from "@/components/ui/Tooltip";
import { MAX_NAME_LENGTH } from "@/lib/config";
import { buildDeviceOptions, pickSelectedDevice, type DeviceOption } from "@/lib/devices";
import { useStoredDisplayName } from "@/lib/hooks";
import { groupMediaProblems, type MediaKind } from "@/lib/mediaErrors";
import { DEFAULT_MEDIA_PREFS, type MediaPrefs } from "@/lib/mediaPrefs";
import { saveDisplayName } from "@/lib/storage";
import { strings } from "@/lib/strings";
import type { JoinSettings } from "./connectToMeeting";
import { MediaProblemPanel } from "./MediaProblemPanel";
import { supportsSpeakerSelection, useMediaDeviceList, usePreviewMedia } from "./usePreviewMedia";

/**
 * 會前預覽：左邊是自己的鏡頭畫面（名字在左上、麥克風／鏡頭圓鈕在下方中間）與三個裝置選單；
 * 右邊「準備好加入了嗎？」、名字欄位、「立即加入」。
 * 第一次進來時瀏覽器會詢問鏡頭和麥克風權限；開關與裝置選擇記在 localStorage。
 */
export function PreJoin({
  prefs,
  onChangePrefs,
  joining,
  error,
  onJoin,
}: {
  /** 記住的選擇；剛載入、還沒讀到時是 null（這時先不開鏡頭）。 */
  prefs: MediaPrefs | null;
  onChangePrefs: (patch: Partial<MediaPrefs>) => void;
  joining: boolean;
  error: string | null;
  /** 加入會議：名字、麥克風／鏡頭開關，以及選單上顯示的裝置（都是這台電腦現在接著的裝置）。 */
  onJoin: (name: string, media: Omit<JoinSettings, "name">) => void;
}) {
  const storedName = useStoredDisplayName();
  const [typedName, setTypedName] = useState<string | null>(null);
  const name = typedName ?? storedName ?? "";
  const canJoin = name.trim().length > 0 && prefs !== null && !joining;

  const choices = prefs ?? DEFAULT_MEDIA_PREFS;
  const media = usePreviewMedia({
    enabled: prefs !== null,
    micOn: choices.micOn,
    camOn: choices.camOn,
    micId: choices.micId,
    camId: choices.camId,
  });
  const micOn = choices.micOn && !media.problems.audio;
  const camOn = choices.camOn && !media.problems.video;

  const microphones = useMediaDeviceList("audioinput", media.version);
  const speakers = useMediaDeviceList("audiooutput", media.version);
  const cameras = useMediaDeviceList("videoinput", media.version);
  const speakerSelectable = useSyncExternalStore(
    subscribeNothing,
    supportsSpeakerSelection,
    () => false,
  );

  const micOptions = buildDeviceOptions(microphones, deviceLabels(strings.preJoin.microphone));
  const cameraOptions = buildDeviceOptions(cameras, deviceLabels(strings.preJoin.camera));
  const speakerOptions: DeviceOption[] =
    speakerSelectable && speakers.length > 0
      ? buildDeviceOptions(speakers, deviceLabels(strings.preJoin.speaker))
      : [{ value: "", label: strings.preJoin.systemDefault }];
  const selected = {
    micId: pickSelectedDevice(micOptions, choices.micId, media.activeIds.audio),
    speakerId: pickSelectedDevice(speakerOptions, choices.speakerId),
    camId: pickSelectedDevice(cameraOptions, choices.camId, media.activeIds.video),
  };

  function changeName(value: string) {
    setTypedName(value);
    saveDisplayName(value);
  }

  /** 按預覽畫面上的圓鈕：開關；有問題（例如沒權限）時改成重試。 */
  function toggle(kind: MediaKind) {
    const key = kind === "audio" ? "micOn" : "camOn";
    if (media.problems[kind]) {
      if (!choices[key]) onChangePrefs({ [key]: true });
      media.retry(kind);
      return;
    }
    onChangePrefs({ [key]: !choices[key] });
  }

  function changeDevice(kind: MediaKind, deviceId: string) {
    if (!deviceId) return;
    onChangePrefs(kind === "audio" ? { micId: deviceId } : { camId: deviceId });
    if (media.problems[kind]) media.retry(kind);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || !canJoin) return;
    saveDisplayName(trimmed);
    onJoin(trimmed, { micOn, camOn, ...selected });
  }

  const problemGroups = groupMediaProblems(media.problems);

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-16 shrink-0 items-center px-4">
        <Logo />
      </header>

      <main className="flex flex-1 items-center justify-center px-6 pt-4 pb-16">
        <div className="flex w-full items-center justify-center gap-x-16 gap-y-10 max-lg:flex-col">
          <section className="flex w-full max-w-[680px] flex-col items-center 2xl:max-w-[880px]">
            <div
              data-testid="prejoin-preview"
              data-camera-device={media.videoTrack ? media.activeIds.video : undefined}
              data-mic-device={media.audioTrack ? media.activeIds.audio : undefined}
              className="relative aspect-video w-full overflow-hidden rounded-xl bg-preview-off"
            >
              {media.videoTrack && camOn ? (
                <PreviewVideo track={media.videoTrack} />
              ) : (
                <div className="absolute inset-0 grid place-items-center px-6 text-center text-2xl text-white">
                  {prefs === null
                    ? ""
                    : media.problems.video
                      ? strings.preJoin.cameraUnavailable
                      : !choices.camOn
                        ? strings.preJoin.cameraOff
                        : strings.preJoin.cameraStarting}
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
                  disabled={prefs === null}
                  onClick={() => toggle("audio")}
                />
                <PreviewToggle
                  on={camOn}
                  onIcon="videocam"
                  offIcon="videocam_off"
                  label={camOn ? strings.preJoin.turnOffCamera : strings.preJoin.turnOnCamera}
                  disabled={prefs === null}
                  onClick={() => toggle("video")}
                />
              </div>
            </div>

            {problemGroups.map((group) => (
              <MediaProblemPanel key={group.problem} group={group} className="mt-4" />
            ))}

            <div className="mt-4 flex flex-wrap justify-center gap-3">
              <DevicePill
                icon="mic"
                kind={strings.preJoin.microphone}
                options={micOptions}
                value={selected.micId}
                onChange={(id) => changeDevice("audio", id)}
              />
              <DevicePill
                icon="volume_up"
                kind={strings.preJoin.speaker}
                options={speakerOptions}
                value={selected.speakerId}
                onChange={(id) => id && onChangePrefs({ speakerId: id })}
              />
              <DevicePill
                icon="videocam"
                kind={strings.preJoin.camera}
                options={cameraOptions}
                value={selected.camId}
                onChange={(id) => changeDevice("video", id)}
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
                aria-busy={joining || undefined}
                className="state-layer focus-ring mt-6 h-13 w-[240px] rounded-full bg-primary text-base font-medium text-on-primary disabled:bg-on-surface/12 disabled:text-on-surface/38 aria-busy:cursor-progress"
              >
                {joining ? strings.preJoin.joining : strings.preJoin.joinNow}
              </button>
              {error && (
                <p role="alert" className="mt-4 max-w-[300px] text-sm text-error">
                  {error}
                </p>
              )}
            </form>
          </section>
        </div>
      </main>
    </div>
  );
}

function subscribeNothing() {
  return () => {};
}

function deviceLabels(kind: string) {
  return {
    kind,
    permissionNeeded: strings.preJoin.permissionNeeded,
    noDevice: strings.preJoin.noDevice,
  };
}

/** 自己的鏡頭畫面（前鏡頭左右鏡像，跟照鏡子一樣）。 */
function PreviewVideo({ track }: { track: LocalVideoTrack }) {
  const ref = useRef<HTMLVideoElement>(null);
  const mirrored = facingModeFromLocalTrack(track).facingMode === "user";

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    track.attach(element);
    return () => {
      track.detach(element);
    };
  }, [track]);

  return (
    <video
      ref={ref}
      data-testid="prejoin-video"
      autoPlay
      muted
      playsInline
      className={`absolute inset-0 size-full object-cover ${mirrored ? "-scale-x-100" : ""}`}
    />
  );
}

function PreviewToggle({
  on,
  onIcon,
  offIcon,
  label,
  disabled = false,
  onClick,
}: {
  on: boolean;
  onIcon: IconName;
  offIcon: IconName;
  label: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <Tooltip label={label}>
      <button
        type="button"
        aria-label={label}
        disabled={disabled}
        onClick={onClick}
        className={`state-layer focus-ring grid size-14 place-items-center rounded-full text-white [--focus-ring:var(--color-active)] ${
          on ? "border border-white" : "bg-hangup"
        }`}
      >
        <Icon name={on ? onIcon : offIcon} />
      </button>
    </Tooltip>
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
  const label = strings.preJoin.deviceLabel(kind, selected?.label ?? "");
  return (
    // 選單按鈕寬度有限、裝置名稱常被截斷：滑鼠提示顯示完整名稱。
    <Tooltip label={label} tone="dark">
    <Dropdown
      options={options}
      value={value}
      onChange={onChange}
      menuLabel={kind}
      triggerLabel={label}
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
    </Tooltip>
  );
}
