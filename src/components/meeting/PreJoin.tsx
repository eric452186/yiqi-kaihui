"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { facingModeFromLocalTrack, type LocalVideoTrack } from "livekit-client";
import { HomeClock } from "@/components/home/HomeClock";
import { Dropdown, type DropdownOption } from "@/components/ui/Dropdown";
import { Icon, type IconName } from "@/components/ui/Icon";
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
 * 會前預覽：左邊是自己的鏡頭畫面（名字在左下、麥克風／鏡頭方形按鈕在右下）；
 * 右邊「準備好加入了嗎？」、名字欄位、三個裝置選單（直排）、「立即加入」。左上角沒有 logo，右上角是目前時間。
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

  /** 按預覽畫面上的按鈕：開關；有問題（例如沒權限）時改成重試。 */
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
    <div className="paper-grid flex min-h-dvh flex-col">
      {/* 右上角的目前時間（和首頁同一個位置，2026-11-14 使用者要求每一頁都有）。
          這一列原本放 logo（已拿掉），高度沒變，下面的內容位置不會動。 */}
      <header className="flex h-[72px] shrink-0 items-center justify-end px-6 sm:px-10">
        <HomeClock />
      </header>

      <main className="flex flex-1 items-center justify-center px-6 pt-2 pb-16 sm:px-10">
        <div className="grid w-full max-w-[1120px] items-center gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,1.5fr)_minmax(300px,0.72fr)] 2xl:max-w-[1320px]">
          <section className="flex w-full min-w-0 flex-col max-lg:mx-auto max-lg:max-w-[680px]">
            <div
              data-testid="prejoin-preview"
              data-camera-device={media.videoTrack ? media.activeIds.video : undefined}
              data-mic-device={media.audioTrack ? media.activeIds.audio : undefined}
              className="relative aspect-video w-full overflow-hidden rounded-[24px] bg-ink ring-1 ring-ink/15"
            >
              {media.videoTrack && camOn ? (
                <PreviewVideo track={media.videoTrack} />
              ) : (
                <div className="absolute inset-0 grid place-items-center px-6 pb-10 text-center text-xl text-cream">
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
                <span className="absolute bottom-4 left-4 max-w-[calc(100%-10rem)] truncate rounded-lg bg-black/55 px-2.5 py-1.5 text-sm leading-5 font-medium text-white backdrop-blur-sm">
                  {name.trim()}
                </span>
              )}
              <div className="absolute right-4 bottom-4 flex gap-2">
                <PreviewToggle
                  on={micOn}
                  onIcon="mic"
                  offIcon="mic-off"
                  label={micOn ? strings.preJoin.turnOffMic : strings.preJoin.turnOnMic}
                  disabled={prefs === null}
                  onClick={() => toggle("audio")}
                />
                <PreviewToggle
                  on={camOn}
                  onIcon="camera"
                  offIcon="camera-off"
                  label={camOn ? strings.preJoin.turnOffCamera : strings.preJoin.turnOnCamera}
                  disabled={prefs === null}
                  onClick={() => toggle("video")}
                />
              </div>
            </div>

            {problemGroups.map((group) => (
              <MediaProblemPanel key={group.problem} group={group} className="mt-4" />
            ))}
          </section>

          <section className="flex w-full min-w-0 flex-col max-lg:mx-auto max-lg:max-w-[480px]">
            <h1 className="font-display text-[32px] leading-10 font-black text-ink">
              {strings.preJoin.title}
            </h1>
            <form onSubmit={submit} className="mt-7 flex w-full flex-col">
              <NameField value={name} onChange={changeName} />
              <div className="mt-4 flex flex-col gap-2.5">
                <DeviceSelect
                  icon="mic"
                  kind={strings.preJoin.microphone}
                  options={micOptions}
                  value={selected.micId}
                  onChange={(id) => changeDevice("audio", id)}
                />
                <DeviceSelect
                  icon="speaker"
                  kind={strings.preJoin.speaker}
                  options={speakerOptions}
                  value={selected.speakerId}
                  onChange={(id) => id && onChangePrefs({ speakerId: id })}
                />
                <DeviceSelect
                  icon="camera"
                  kind={strings.preJoin.camera}
                  options={cameraOptions}
                  value={selected.camId}
                  onChange={(id) => changeDevice("video", id)}
                />
              </div>
              <button
                type="submit"
                disabled={!canJoin}
                aria-busy={joining || undefined}
                className="state-layer focus-ring stamp mt-8 h-14 w-full rounded-2xl bg-ink text-lg font-semibold text-on-ink disabled:bg-ink/12 disabled:text-ink/40 aria-busy:cursor-progress"
              >
                {joining ? strings.preJoin.joining : strings.preJoin.joinNow}
              </button>
              {error && (
                <p role="alert" className="mt-5 text-sm text-danger">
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

/** 預覽畫面右下的方形按鈕：開著是半透明的深色，關著是朱紅。 */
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
        className={`state-layer focus-ring grid size-12 place-items-center rounded-[14px] text-white [--focus-ring:var(--color-honey)] ${
          on ? "border border-white/30 bg-black/50 backdrop-blur-sm" : "bg-seal"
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
    <div className="w-full">
      <label htmlFor={id} className="mb-2 block text-[13px] leading-5 font-semibold text-ink-soft">
        {strings.preJoin.nameLabel}
      </label>
      <input
        id={id}
        type="text"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        required
        maxLength={MAX_NAME_LENGTH}
        autoComplete="name"
        className="h-13 w-full rounded-xl border border-line-strong bg-card px-4 text-base text-ink outline-none hover:border-ink focus:border-ink focus:shadow-[0_0_0_3px_rgb(28_26_23/0.1)]"
      />
    </div>
  );
}

/** 裝置選單（麥克風、喇叭、鏡頭各一個，直排）。 */
function DeviceSelect<T extends string>({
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
    // 裝置名稱太長會被截斷：滑鼠提示顯示完整名稱。
    <Tooltip label={label} tone="dark" className="w-full">
      <Dropdown
        options={options}
        value={value}
        onChange={onChange}
        menuLabel={kind}
        triggerLabel={label}
        triggerClassName="state-layer focus-ring flex h-12 w-full min-w-0 items-center gap-3 rounded-xl border border-line bg-card/70 pr-3 pl-3.5 text-sm text-ink aria-expanded:border-ink"
        renderTrigger={({ selected: current }) => (
          <>
            <Icon name={icon} size={20} className="text-ink-soft" />
            <span className="min-w-0 flex-1 truncate text-left">{current?.label}</span>
            <Icon name="chevron-down" size={18} className="text-ink-soft" />
          </>
        )}
        menuClassName="overflow-y-auto rounded-[14px] border border-line bg-card p-1.5 shadow-[0_16px_40px_rgb(28_26_23/0.18)] outline-none"
        optionClassName="flex h-11 shrink-0 items-center rounded-lg px-3 text-sm text-ink not-aria-selected:data-active:bg-ink/7 aria-selected:bg-ink aria-selected:text-on-ink"
        menuMinWidth={280}
      />
    </Tooltip>
  );
}
