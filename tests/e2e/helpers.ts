import { expect, type Locator, type Page } from "@playwright/test";
import { RoomServiceClient } from "livekit-server-sdk";

/** 網址列的會議代碼，例如 /abc-defg-hij。 */
export const MEETING_PATH = /\/([a-z]{3}-[a-z]{4}-[a-z]{3})$/;

// ParticipantInfo.Kind.AGENT（@livekit/protocol）：翻譯 Agent 進房時的參與者種類。
const AGENT_KIND = 4;

let roomService: RoomServiceClient | null = null;

/** 用根目錄 .env.local 的 LiveKit 金鑰查房間裡的參與者（只在測試程式裡讀，不印出來）。 */
function getRoomService(): RoomServiceClient {
  if (!roomService) {
    process.loadEnvFile(".env.local");
    const url = process.env.LIVEKIT_URL;
    const key = process.env.LIVEKIT_API_KEY;
    const secret = process.env.LIVEKIT_API_SECRET;
    if (!url || !key || !secret) throw new Error(".env.local 缺少 LiveKit 設定");
    roomService = new RoomServiceClient(url.replace(/^ws/, "http"), key, secret);
  }
  return roomService;
}

export async function listParticipants(room: string) {
  const participants = await getRoomService().listParticipants(room);
  return participants.map((p) => ({ identity: p.identity, name: p.name, isAgent: p.kind === AGENT_KIND }));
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
