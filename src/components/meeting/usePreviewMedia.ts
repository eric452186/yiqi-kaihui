"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  createLocalAudioTrack,
  createLocalTracks,
  createLocalVideoTrack,
  Mutex,
  Room,
  Track,
  VideoPresets,
  type LocalAudioTrack,
  type LocalTrack,
  type LocalVideoTrack,
} from "livekit-client";
import { classifyMediaError, type MediaKind, type MediaProblem } from "@/lib/mediaErrors";

/**
 * 會前預覽的鏡頭與麥克風（還沒連進 LiveKit 房間，只在本機開啟）。
 * - 第一次開啟時鏡頭和麥克風一起要權限（瀏覽器只跳一次詢問視窗）。
 * - 開關關掉就停止裝置（鏡頭燈熄滅）；換裝置就重新開啟該裝置。
 * - 無法使用時記下原因（沒有權限、找不到、被占用），等使用者按按鈕重試或改好權限後自動重試。
 * 加入會議時這裡的裝置會先關掉，進房後由 LiveKit 依同樣的選擇重新開啟（照 LiveKit 官方 meet 範例）。
 */

export const PREVIEW_VIDEO_RESOLUTION = VideoPresets.h720.resolution;

interface Desired {
  micOn: boolean;
  camOn: boolean;
  micId: string;
  camId: string;
}

type Tracks = { audio: LocalAudioTrack | null; video: LocalVideoTrack | null };
type Problems = Record<MediaKind, MediaProblem | null>;

const NO_PROBLEMS: Problems = { audio: null, video: null };

export interface PreviewMedia {
  videoTrack: LocalVideoTrack | null;
  audioTrack: LocalAudioTrack | null;
  problems: Problems;
  /** 每次成功開啟裝置就加一：裝置選單據此重新讀取裝置名稱。 */
  version: number;
  /** 正在使用的裝置 ID（使用者沒選過時，選單顯示這個）。 */
  activeIds: Record<MediaKind, string>;
  /** 清掉這個裝置的問題並重新開啟（按預覽畫面上的按鈕、或權限改成允許時）。 */
  retry: (kind: MediaKind) => void;
}

/**
 * 開啟裝置的設定。指定裝置時一定要用 exact：只寫 deviceId 時瀏覽器把它當「偏好」，
 * Chrome 可能還是開第一個鏡頭（實測假鏡頭 fake_device_1 會開成 fake_device_0）。
 */
export function captureOptions(kind: MediaKind, deviceId: string) {
  const device = deviceId ? { deviceId: { exact: deviceId } } : {};
  return kind === "video" ? { ...device, resolution: PREVIEW_VIDEO_RESOLUTION } : device;
}

export function usePreviewMedia({
  enabled,
  micOn,
  camOn,
  micId,
  camId,
}: Desired & { enabled: boolean }): PreviewMedia {
  const [tracks, setTracks] = useState<Tracks>({ audio: null, video: null });
  const [problems, setProblems] = useState<Problems>(NO_PROBLEMS);
  const [version, setVersion] = useState(0);
  const [activeIds, setActiveIds] = useState<Record<MediaKind, string>>({ audio: "", video: "" });
  const [attempt, setAttempt] = useState(0);

  // 非同步流程讀寫的最新狀態（每次只跑一個流程，避免同時開兩次鏡頭）。
  const lock = useMemo(() => new Mutex(), []);
  const desiredRef = useRef<Desired>({ micOn, camOn, micId, camId });
  const tracksRef = useRef<Tracks>({ audio: null, video: null });
  const problemsRef = useRef<Problems>(NO_PROBLEMS);
  // 使用者要求重試、但還沒輪到的裝置（由下一次流程清掉問題後重新開啟）。
  const retryRef = useRef<Record<MediaKind, boolean>>({ audio: false, video: false });
  const deviceIdsRef = useRef<Record<MediaKind, string>>({ audio: "", video: "" });
  const aliveRef = useRef(true);

  // 離開會前預覽（例如加入會議）時關掉裝置。
  useEffect(() => {
    aliveRef.current = true;
    const current = tracksRef.current;
    return () => {
      aliveRef.current = false;
      current.audio?.stop();
      current.video?.stop();
      current.audio = null;
      current.video = null;
    };
  }, []);

  const reconcile = useCallback(async () => {
    const unlock = await lock.lock();
    try {
      if (!aliveRef.current) return;
      const desired = desiredRef.current;
      const current = tracksRef.current;
      const nextProblems: Problems = { ...problemsRef.current };
      const retrying = (["audio", "video"] as const).filter((kind) => retryRef.current[kind]);
      if (retrying.length > 0) {
        for (const kind of retrying) {
          nextProblems[kind] = null;
          retryRef.current[kind] = false;
        }
        // 先收起說明（瀏覽器可能正在等使用者按「允許」）。
        problemsRef.current = { ...nextProblems };
        setProblems(problemsRef.current);
      }
      const want: Record<MediaKind, boolean> = { audio: desired.micOn, video: desired.camOn };
      const wantedId: Record<MediaKind, string> = { audio: desired.micId, video: desired.camId };
      const need: MediaKind[] = [];

      for (const kind of ["video", "audio"] as const) {
        const track = current[kind];
        if (!want[kind]) {
          if (track) {
            track.stop();
            current[kind] = null;
          }
          continue;
        }
        if (track) {
          // 已經開著：使用者換了裝置就切過去。
          if (wantedId[kind] && wantedId[kind] !== deviceIdsRef.current[kind]) {
            try {
              await track.setDeviceId({ exact: wantedId[kind] });
              deviceIdsRef.current[kind] = (await track.getDeviceId(false)) ?? wantedId[kind];
            } catch (error) {
              track.stop();
              current[kind] = null;
              nextProblems[kind] = classifyMediaError(error);
            }
          }
          continue;
        }
        // 有問題的裝置不自動重試，等使用者按按鈕（retry）。
        if (!nextProblems[kind]) need.push(kind);
      }

      if (need.length > 0) {
        const created = await createTracks(need, wantedId, nextProblems);
        if (!aliveRef.current) {
          created.forEach((track) => track.stop());
          return;
        }
        for (const track of created) {
          const kind: MediaKind = track.kind === Track.Kind.Video ? "video" : "audio";
          if (kind === "video") current.video = track as LocalVideoTrack;
          else current.audio = track as LocalAudioTrack;
          deviceIdsRef.current[kind] = (await track.getDeviceId(false)) ?? "";
        }
        if (created.length > 0) setVersion((value) => value + 1);
      }

      problemsRef.current = nextProblems;
      setProblems(nextProblems);
      setTracks({ audio: current.audio, video: current.video });
      setActiveIds({ ...deviceIdsRef.current });
    } finally {
      unlock();
    }
  }, [lock]);

  useEffect(() => {
    desiredRef.current = { micOn, camOn, micId, camId };
    if (!enabled) return;
    void reconcile();
  }, [enabled, micOn, camOn, micId, camId, attempt, reconcile]);

  const retry = useCallback((kind: MediaKind) => {
    retryRef.current[kind] = true;
    setAttempt((value) => value + 1);
  }, []);

  // 使用者到網站設定把權限改成「允許」時，自動重新開啟（不用重新整理）。
  useEffect(() => {
    if (!enabled || typeof navigator === "undefined" || !navigator.permissions?.query) return;
    let cancelled = false;
    const cleanups: Array<() => void> = [];
    const watch = async (name: string, kind: MediaKind) => {
      try {
        const status = await navigator.permissions.query({ name: name as PermissionName });
        if (cancelled) return;
        const onChange = () => {
          if (status.state === "granted" && problemsRef.current[kind] === "denied") retry(kind);
        };
        status.addEventListener("change", onChange);
        cleanups.push(() => status.removeEventListener("change", onChange));
      } catch {
        // 有些瀏覽器不支援查詢鏡頭／麥克風權限；使用者仍可按按鈕或重新整理。
      }
    };
    void watch("camera", "video");
    void watch("microphone", "audio");
    return () => {
      cancelled = true;
      cleanups.forEach((cleanup) => cleanup());
    };
  }, [enabled, retry]);

  return {
    videoTrack: tracks.video,
    audioTrack: tracks.audio,
    problems,
    version,
    activeIds,
    retry,
  };
}

/**
 * 開啟需要的裝置。兩個都要時用同一次請求（瀏覽器只問一次）；
 * 失敗時把原因記到 problems，能分開試的就分開再試一次，找出是哪一個有問題。
 */
async function createTracks(
  kinds: MediaKind[],
  deviceIds: Record<MediaKind, string>,
  problems: Problems,
): Promise<LocalTrack[]> {
  const createKind = (kind: MediaKind, deviceId: string): Promise<LocalTrack> =>
    kind === "video"
      ? createLocalVideoTrack(captureOptions("video", deviceId))
      : createLocalAudioTrack(captureOptions("audio", deviceId));

  const createOne = async (kind: MediaKind): Promise<LocalTrack[]> => {
    try {
      return [await createKind(kind, deviceIds[kind])];
    } catch (error) {
      let problem = classifyMediaError(error);
      if (problem === "notFound" && deviceIds[kind]) {
        // 記住的裝置已經拔掉了：改用瀏覽器的預設裝置。
        try {
          return [await createKind(kind, "")];
        } catch (fallbackError) {
          problem = classifyMediaError(fallbackError);
        }
      }
      problems[kind] = problem;
      return [];
    }
  };

  if (kinds.length === 1) return createOne(kinds[0]);

  try {
    return await createLocalTracks({
      audio: captureOptions("audio", deviceIds.audio),
      video: captureOptions("video", deviceIds.video),
    });
  } catch (error) {
    const problem = classifyMediaError(error);
    if (problem === "denied") {
      // 拒絕權限時不分開重問（避免連跳兩次詢問視窗），先看瀏覽器記住的權限狀態。
      const states = await queryPermissionStates();
      const created: LocalTrack[] = [];
      for (const kind of kinds) {
        if (states[kind] === "granted") created.push(...(await createOne(kind)));
        else problems[kind] = "denied";
      }
      return created;
    }
    // 找不到或被占用：分開試，找出是哪一個（權限已經有了，不會再跳詢問視窗）。
    const created: LocalTrack[] = [];
    for (const kind of kinds) created.push(...(await createOne(kind)));
    return created;
  }
}

async function queryPermissionStates(): Promise<Record<MediaKind, PermissionState | "unknown">> {
  const query = async (name: string): Promise<PermissionState | "unknown"> => {
    try {
      return (await navigator.permissions.query({ name: name as PermissionName })).state;
    } catch {
      return "unknown";
    }
  };
  const [video, audio] = await Promise.all([query("camera"), query("microphone")]);
  return { audio, video };
}

/** 某一類的本機裝置清單；裝置插拔或取得權限（version 改變）時重新讀取。 */
export function useMediaDeviceList(kind: MediaDeviceKind, version: number): MediaDeviceInfo[] {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);

  useEffect(() => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices) return;
    let active = true;
    const update = () => {
      // false：不為了讀裝置名稱另外要權限（權限由預覽的鏡頭／麥克風取得）。
      Room.getLocalDevices(kind, false)
        .then((list) => {
          if (active) setDevices(list);
        })
        .catch(() => {});
    };
    update();
    navigator.mediaDevices.addEventListener("devicechange", update);
    return () => {
      active = false;
      navigator.mediaDevices.removeEventListener("devicechange", update);
    };
  }, [kind, version]);

  return devices;
}

/** 這個瀏覽器能不能選喇叭（Safari 等不支援時，喇叭選單只有「系統預設」）。 */
export function supportsSpeakerSelection(): boolean {
  return typeof HTMLMediaElement !== "undefined" && "setSinkId" in HTMLMediaElement.prototype;
}
