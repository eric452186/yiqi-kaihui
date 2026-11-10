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
