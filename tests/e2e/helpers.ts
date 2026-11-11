import { execFileSync } from "node:child_process";
import { expect, type Locator, type Page } from "@playwright/test";
import { AgentDispatchClient, RoomServiceClient } from "livekit-server-sdk";
import { TRANSLATOR_AGENT_NAME } from "../../src/lib/config";

/** 網址列的會議代碼，例如 /abc-defg-hij。 */
export const MEETING_PATH = /\/([a-z]{3}-[a-z]{4}-[a-z]{3})$/;

// ParticipantInfo.Kind.AGENT（@livekit/protocol）：翻譯 Agent 進房時的參與者種類。
const AGENT_KIND = 4;

let credentials: { host: string; key: string; secret: string } | null = null;
let roomService: RoomServiceClient | null = null;
let dispatchService: AgentDispatchClient | null = null;

/** 根目錄 .env.local 的 LiveKit 金鑰（只在測試程式裡讀，不印出來）。 */
function getCredentials() {
  if (!credentials) {
    process.loadEnvFile(".env.local");
    const url = process.env.LIVEKIT_URL;
    const key = process.env.LIVEKIT_API_KEY;
    const secret = process.env.LIVEKIT_API_SECRET;
    if (!url || !key || !secret) throw new Error(".env.local 缺少 LiveKit 設定");
    credentials = { host: url.replace(/^ws/, "http"), key, secret };
  }
  return credentials;
}

function getRoomService(): RoomServiceClient {
  if (!roomService) {
    const { host, key, secret } = getCredentials();
    roomService = new RoomServiceClient(host, key, secret);
  }
  return roomService;
}

function getDispatchService(): AgentDispatchClient {
  if (!dispatchService) {
    const { host, key, secret } = getCredentials();
    dispatchService = new AgentDispatchClient(host, key, secret);
  }
  return dispatchService;
}

/** 房間裡的參與者（LiveKit 伺服器的資料），含每個人發布的音軌名稱。 */
export async function listParticipants(room: string) {
  const participants = await getRoomService().listParticipants(room);
  return participants.map((p) => ({
    identity: p.identity,
    name: p.name,
    isAgent: p.kind === AGENT_KIND,
    trackNames: p.tracks.map((track) => track.name),
  }));
}

/** 翻譯 Agent 目前發布的音軌名稱（例如 tx:<講者>:ja）。 */
export async function agentTrackNames(room: string): Promise<string[]> {
  return (await listParticipants(room)).filter((p) => p.isAgent).flatMap((p) => p.trackNames);
}

/** 把翻譯 Agent 移出房間（模擬 Agent 停止運作）；回傳它的 identity。 */
export async function removeAgentFromRoom(room: string): Promise<string> {
  const agent = (await listParticipants(room)).find((p) => p.isAgent);
  if (!agent) throw new Error("房間裡沒有翻譯 Agent");
  await getRoomService().removeParticipant(room, agent.identity);
  return agent.identity;
}

/** 重新派送翻譯 Agent 到房間（token 裡的派送只在房間建立時生效，Agent 離開後要這樣叫回來）。 */
export async function dispatchTranslator(room: string): Promise<void> {
  await getDispatchService().createDispatch(room, TRANSLATOR_AGENT_NAME, {
    metadata: JSON.stringify({ sessionId: room }),
  });
}

/** 除錯面板（?debug=1）裡某位講者那一列：data-lang、data-listening、data-track。 */
export function debugSpeaker(page: Page, identity: string): Locator {
  return page.locator(`[data-testid="debug-speaker"][data-identity="${identity}"]`);
}

/** 會議室：打開語音翻譯面板，在「你偏好的語言」選一種語言，再關上面板。 */
export async function chooseLanguage(page: Page, label: string) {
  const panel = page.getByRole("complementary", { name: "語音翻譯" });
  if (!(await panel.isVisible())) await controlButton(page, "語音翻譯").click();
  await panel.locator('button[aria-haspopup="listbox"]').click();
  await page.getByRole("option", { name: label, exact: true }).click();
  await expect(panel.locator('button[aria-haspopup="listbox"]')).toContainText(label);
  await controlButton(page, "語音翻譯").click();
  await expect(panel).toHaveCount(0);
}

/** 會前預覽：把麥克風關掉（同一台電腦只讓說話的人開麥克風）。 */
export async function turnOffPreJoinMic(page: Page) {
  const micOff = page.getByRole("button", { name: "開啟麥克風", exact: true });
  const micOn = page.getByRole("button", { name: "關閉麥克風", exact: true });
  await expect(micOn.or(micOff)).toBeVisible();
  if (await micOn.isVisible()) await micOn.click();
  await expect(micOff).toBeVisible();
}

/** 字幕區（我的 lang 不是原文時才有）。 */
export function captionsArea(page: Page): Locator {
  return page.getByTestId("captions-area");
}

/** 字幕區目前的每一段：名字列、字幕、是否已結束（final）。 */
export async function captionSegments(page: Page) {
  return page.getByTestId("caption-segment").evaluateAll((elements) =>
    elements.map((element) => ({
      id: element.getAttribute("data-segment-id") ?? "",
      label: element.querySelector('[data-testid="caption-speaker"]')?.textContent ?? "",
      text: element.querySelector('[data-testid="caption-text"]')?.textContent ?? "",
      final: element.getAttribute("data-final") === "true",
      sourceLang: element.getAttribute("data-source-lang") ?? "",
    })),
  );
}

export type CaptionSnapshot = Awaited<ReturnType<typeof captionSegments>>[number];

/** 字幕區某個時間點的樣子（startCaptionRecorder 每 200 毫秒記一筆）。 */
export interface CaptionSample {
  segments: CaptionSnapshot[];
  scrollTop: number;
  clientHeight: number;
  scrollHeight: number;
}

/** 開始記錄字幕區：每 200 毫秒記下每一段的內容與捲動位置（看字幕是不是逐步出現、自動捲動）。 */
export async function startCaptionRecorder(page: Page) {
  await page.evaluate(() => {
    const store = window as unknown as { __captionSamples: unknown[]; __captionTimer: number };
    store.__captionSamples = [];
    store.__captionTimer = window.setInterval(() => {
      const area = document.querySelector<HTMLElement>('[data-testid="captions-area"]');
      if (!area) return;
      const segments = [...area.querySelectorAll('[data-testid="caption-segment"]')].map(
        (element) => ({
          id: element.getAttribute("data-segment-id") ?? "",
          label: element.querySelector('[data-testid="caption-speaker"]')?.textContent ?? "",
          text: element.querySelector('[data-testid="caption-text"]')?.textContent ?? "",
          final: element.getAttribute("data-final") === "true",
          sourceLang: element.getAttribute("data-source-lang") ?? "",
        }),
      );
      store.__captionSamples.push({
        segments,
        scrollTop: area.scrollTop,
        clientHeight: area.clientHeight,
        scrollHeight: area.scrollHeight,
      });
    }, 200);
  });
}

export async function stopCaptionRecorder(page: Page): Promise<CaptionSample[]> {
  return page.evaluate(() => {
    const store = window as unknown as { __captionSamples: CaptionSample[]; __captionTimer: number };
    window.clearInterval(store.__captionTimer);
    return store.__captionSamples;
  });
}

/** 遠端參與者的格子（用名字找）。 */
export function tileOf(page: Page, name: string): Locator {
  return page.locator(`[data-testid="participant-tile"][data-participant-name="${name}"]`);
}

/** 影片元素真的有畫面在動（寬度大於 0、播放時間持續前進）。 */
export async function expectVideoPlaying(video: Locator) {
  await expect(video).toBeVisible();
  await expect
    .poll(async () =>
      video.evaluate(async (element: HTMLVideoElement) => {
        const start = element.currentTime;
        await new Promise((resolve) => setTimeout(resolve, 400));
        return element.videoWidth > 0 && !element.paused && element.currentTime > start;
      }),
    )
    .toBe(true);
}

/**
 * 這個分頁收到的遠端聲音有多大（0–1）：把會議室播放中的 <audio> 接到 WebAudio 量音量。
 * 只算正在播放的聲音（暫停或沒有音軌的不算）。
 */
export async function remoteAudioPeak(page: Page): Promise<number> {
  return page.evaluate(async () => {
    const elements = [...document.querySelectorAll("audio")].filter(
      (element) =>
        !element.paused &&
        element.srcObject instanceof MediaStream &&
        element.srcObject.getAudioTracks().some((track) => track.readyState === "live"),
    );
    if (elements.length === 0) return 0;
    const context = new AudioContext();
    await context.resume();
    const analysers = elements.map((element) => {
      const source = context.createMediaStreamSource(element.srcObject as MediaStream);
      const analyser = context.createAnalyser();
      analyser.fftSize = 2048;
      source.connect(analyser);
      return analyser;
    });
    const data = new Float32Array(2048);
    let peak = 0;
    for (let i = 0; i < 25; i++) {
      await new Promise((resolve) => setTimeout(resolve, 80));
      for (const analyser of analysers) {
        analyser.getFloatTimeDomainData(data);
        for (const value of data) peak = Math.max(peak, Math.abs(value));
      }
    }
    await context.close();
    return peak;
  });
}

/** 會議室底部列的按鈕（用 aria-label，例如「關閉麥克風」）。 */
export function controlButton(page: Page, label: string): Locator {
  return page.locator("footer").getByRole("button", { name: label, exact: true });
}

export async function backgroundColor(locator: Locator): Promise<string> {
  return locator.evaluate((element) => getComputedStyle(element).backgroundColor);
}

/** 會前預覽：輸入名字、按「立即加入」，等到會議室出現。 */
export async function joinFromPreJoin(page: Page, name: string) {
  const nameField = page.getByLabel("你的名字");
  await nameField.fill(name);
  const joinButton = page.getByRole("button", { name: "立即加入" });
  await expect(joinButton).toBeEnabled();
  await joinButton.click();
  await expect(page.locator("footer").getByRole("button", { name: "退出通話" })).toBeVisible();
}

// ── 階段 5：斷線、裝置、背景、資源清理用的輔助函式 ─────────────────────────

/** 會議室底部的提示（例如 reconnecting、reconnected、device-audio）。 */
export function notice(page: Page, id: string): Locator {
  return page.getByTestId(`notice-${id}`);
}

/**
 * 這台電腦上翻譯 Agent 的所有行程（pnpm run dev 的 `src/agent.py dev` 和它開的子行程）。
 * 用來模擬「跑 Agent 的電腦斷網」：整組暫停（SIGSTOP）再繼續（SIGCONT）。
 */
export function agentProcessIds(): number[] {
  const rows = execFileSync("ps", ["-axo", "pid=,ppid=,command="], { encoding: "utf8" })
    .split("\n")
    .map((line) => line.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/))
    .filter((match): match is RegExpMatchArray => match !== null)
    .map(([, pid, ppid, command]) => ({ pid: Number(pid), ppid: Number(ppid), command }));
  const roots = rows.filter((row) => /python\S*\s+src\/agent\.py\s+dev/.test(row.command)).map((row) => row.pid);
  const ids = new Set(roots);
  let grew = true;
  while (grew) {
    grew = false;
    for (const row of rows) {
      if (ids.has(row.ppid) && !ids.has(row.pid)) {
        ids.add(row.pid);
        grew = true;
      }
    }
  }
  return [...ids];
}

/**
 * 暫停翻譯 Agent 的所有行程（SIGSTOP）：Agent 還在房間裡，但什麼都不做（不會開新的翻譯、
 * 不會發布譯音）。回傳被暫停的行程，一定要再用 continueAgentProcesses 讓它們繼續。
 */
export function stopAgentProcesses(): number[] {
  const ids = agentProcessIds();
  if (ids.length === 0) throw new Error("找不到翻譯 Agent 的行程：請確認 pnpm run dev 有在跑");
  for (const pid of ids) process.kill(pid, "SIGSTOP");
  return ids;
}

/** 讓 stopAgentProcesses 暫停的行程繼續（SIGCONT）。 */
export function continueAgentProcesses(ids: readonly number[]): void {
  for (const pid of ids) {
    try {
      process.kill(pid, "SIGCONT");
    } catch {
      // 行程已經結束
    }
  }
}

/** 暫停翻譯 Agent 的所有行程 seconds 秒再繼續（一定會繼續，即使中途出錯）。 */
export async function pauseAgentProcesses(page: Page, seconds: number): Promise<void> {
  const ids = stopAgentProcesses();
  try {
    await page.waitForTimeout(seconds * 1000);
  } finally {
    continueAgentProcesses(ids);
  }
}

/**
 * 模擬會議中把麥克風拔掉（Chrome 的假裝置不能真的拔）：讓目前的麥克風音軌發出 ended 事件；
 * devicesLeft＝false 時同時假裝電腦上沒有任何麥克風（getUserMedia 找不到、清單沒有）。
 * 需要 ?debug=1（window.__yiqiDebug）。
 */
export async function simulateMicUnplug(page: Page, devicesLeft: boolean): Promise<void> {
  await page.evaluate((left) => {
    const debug = (window as unknown as { __yiqiDebug: { room: import("livekit-client").Room } }).__yiqiDebug;
    const publication = debug.room.localParticipant.getTrackPublication(
      "microphone" as import("livekit-client").Track.Source,
    );
    const track = publication?.track?.mediaStreamTrack;
    if (!track) throw new Error("沒有麥克風音軌");
    const media = navigator.mediaDevices as MediaDevices & {
      __original?: { getUserMedia: MediaDevices["getUserMedia"]; enumerateDevices: MediaDevices["enumerateDevices"] };
    };
    if (!left && !media.__original) {
      const original = {
        getUserMedia: media.getUserMedia.bind(media),
        enumerateDevices: media.enumerateDevices.bind(media),
      };
      media.__original = original;
      media.getUserMedia = async (constraints) => {
        if (constraints?.audio) throw new DOMException("Requested device not found", "NotFoundError");
        return original.getUserMedia(constraints);
      };
      media.enumerateDevices = async () =>
        (await original.enumerateDevices()).filter((device) => device.kind !== "audioinput");
    }
    track.stop();
    track.dispatchEvent(new Event("ended"));
  }, devicesLeft);
}

/** 模擬把麥克風接回去：恢復裝置清單，發出 devicechange 事件。 */
export async function simulateMicReplug(page: Page): Promise<void> {
  await page.evaluate(() => {
    const media = navigator.mediaDevices as MediaDevices & {
      __original?: { getUserMedia: MediaDevices["getUserMedia"]; enumerateDevices: MediaDevices["enumerateDevices"] };
    };
    if (media.__original) {
      media.getUserMedia = media.__original.getUserMedia;
      media.enumerateDevices = media.__original.enumerateDevices;
      delete media.__original;
    }
    media.dispatchEvent(new Event("devicechange"));
  });
}

/**
 * 模擬「Wi-Fi 連著但其實沒有網路」：把這個分頁收聽用的 WebRTC 連線狀態改成 disconnected
 * （真的斷網時 Chrome 幾秒內會變成這樣）；restore＝true 時改回真正的狀態。需要 ?debug=1。
 */
export async function simulateWebRtcDown(page: Page, down: boolean): Promise<number> {
  return page.evaluate((isDown) => {
    const store = window as unknown as {
      __yiqiDebug: { room: import("livekit-client").Room };
      __iceOverrides?: RTCIceTransport[];
    };
    if (!isDown) {
      for (const transport of store.__iceOverrides ?? []) {
        delete (transport as unknown as { state?: string }).state;
        transport.dispatchEvent(new Event("statechange"));
      }
      const count = store.__iceOverrides?.length ?? 0;
      store.__iceOverrides = [];
      return count;
    }
    const transports = new Set<RTCIceTransport>();
    for (const participant of store.__yiqiDebug.room.remoteParticipants.values()) {
      for (const publication of participant.trackPublications.values()) {
        const transport = publication.track?.receiver?.transport?.iceTransport;
        if (transport) transports.add(transport);
      }
    }
    for (const transport of transports) {
      Object.defineProperty(transport, "state", { configurable: true, get: () => "disconnected" });
      transport.dispatchEvent(new Event("statechange"));
    }
    store.__iceOverrides = [...transports];
    return transports.size;
  }, down);
}

/** 凍結分頁（像手機切到背景或省電模式：程式完全暫停）ms 毫秒後恢復。 */
export async function freezePage(page: Page, ms: number): Promise<void> {
  const session = await page.context().newCDPSession(page);
  try {
    await session.send("Page.setWebLifecycleState", { state: "frozen" });
    await new Promise((resolve) => setTimeout(resolve, ms));
  } finally {
    await session.send("Page.setWebLifecycleState", { state: "active" });
    await session.detach();
  }
}

/** 字幕區目前最後一段的 id（看有沒有新的字幕進來）。 */
export async function lastCaptionId(page: Page): Promise<string> {
  const segments = await captionSegments(page);
  return segments.at(-1)?.id ?? "";
}

/** 會前預覽：把鏡頭關掉。 */
export async function turnOffPreJoinCamera(page: Page) {
  const camOff = page.getByRole("button", { name: "開啟鏡頭", exact: true });
  const camOn = page.getByRole("button", { name: "關閉鏡頭", exact: true });
  await expect(camOn.or(camOff)).toBeVisible();
  if (await camOn.isVisible()) await camOn.click();
  await expect(camOff).toBeVisible();
}

/** 隨機的會議代碼（abc-defg-hij 格式），測試之間不共用房間。 */
export function randomMeetingCode(): string {
  const letters = (n: number) =>
    Array.from({ length: n }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join("");
  return `${letters(3)}-${letters(4)}-${letters(3)}`;
}

/** 目前焦點所在元素的 aria-label。 */
export async function focusedLabel(page: Page): Promise<string | null> {
  return page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? null);
}

/**
 * 模擬分頁切到背景／回到前景：headless Chrome 不會真的把分頁藏起來（bringToFront 不改變
 * visibilityState），所以改寫 document.visibilityState 並發出 visibilitychange（頁面與 livekit-client
 * 收到的就是這個事件，例如背景時暫停收畫面）。更嚴重的「分頁被凍結」用 freezePage。
 */
export async function setPageHidden(page: Page, hidden: boolean): Promise<void> {
  await page.evaluate((isHidden) => {
    if (isHidden) {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
      Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    } else {
      delete (document as unknown as { visibilityState?: string }).visibilityState;
      delete (document as unknown as { hidden?: boolean }).hidden;
    }
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
}
