import { expect, test, type CDPSession, type Page } from "@playwright/test";
import { MEETING_PATH, chooseLanguage, controlButton, joinFromPreJoin, turnOffPreJoinMic } from "./helpers";

/**
 * 階段 5：資源清理。同一個分頁連續進出會議 10 次（每次換語言、開關面板），每次離開後強制
 * 回收記憶體（GC）再量：WebRTC 連線、鏡頭／麥克風、<audio>／<video> 都要釋放，
 * JS 記憶體、DOM 節點、事件監聽數不能一直增加。
 */

const CYCLES = 10;
const LANGUAGES = ["日文", "原文", "繁體中文", "英文", "原文"];

/** 在頁面載入前記下每個 RTCPeerConnection 與 getUserMedia 的音軌（用 WeakRef，不會讓它們留在記憶體）。 */
function trackResources() {
  const store = window as unknown as {
    __pcs: WeakRef<RTCPeerConnection>[];
    __tracks: WeakRef<MediaStreamTrack>[];
  };
  store.__pcs = [];
  store.__tracks = [];
  const Original = window.RTCPeerConnection;
  class TrackedPeerConnection extends Original {
    constructor(...args: ConstructorParameters<typeof RTCPeerConnection>) {
      super(...args);
      store.__pcs.push(new WeakRef(this));
    }
  }
  window.RTCPeerConnection = TrackedPeerConnection;
  const media = navigator.mediaDevices;
  const getUserMedia = media.getUserMedia.bind(media);
  media.getUserMedia = async (constraints) => {
    const stream = await getUserMedia(constraints);
    for (const track of stream.getTracks()) store.__tracks.push(new WeakRef(track));
    return stream;
  };
}

interface Snapshot {
  heapMB: number;
  nodes: number;
  listeners: number;
  openPeerConnections: number;
  liveMediaTracks: number;
  audioElements: number;
  videoElements: number;
}

async function measure(page: Page, cdp: CDPSession): Promise<Snapshot> {
  for (let i = 0; i < 3; i++) {
    await cdp.send("HeapProfiler.collectGarbage");
    await page.waitForTimeout(200);
  }
  const { metrics } = await cdp.send("Performance.getMetrics");
  const value = (name: string) => metrics.find((metric) => metric.name === name)?.value ?? 0;
  const live = await page.evaluate(() => {
    const store = window as unknown as {
      __pcs: WeakRef<RTCPeerConnection>[];
      __tracks: WeakRef<MediaStreamTrack>[];
    };
    const pcs = store.__pcs.map((ref) => ref.deref()).filter((pc) => pc !== undefined);
    const tracks = store.__tracks.map((ref) => ref.deref()).filter((track) => track !== undefined);
    return {
      openPeerConnections: pcs.filter((pc) => pc.connectionState !== "closed" && pc.signalingState !== "closed").length,
      liveMediaTracks: tracks.filter((track) => track.readyState === "live").length,
      audioElements: document.querySelectorAll("audio").length,
      videoElements: document.querySelectorAll("video").length,
    };
  });
  return {
    heapMB: Math.round((value("JSHeapUsedSize") / 2 ** 20) * 100) / 100,
    nodes: value("Nodes"),
    listeners: value("JSEventListeners"),
    ...live,
  };
}

test(`連續進出會議 ${CYCLES} 次：連線、鏡頭麥克風、聲音元素都釋放，記憶體沒有一直增加`, async ({ page }) => {
  test.setTimeout(360_000);
  await page.addInitScript(trackResources);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Performance.enable");

  await page.goto("/");
  await page.getByRole("button", { name: "發起會議" }).click();
  await expect(page).toHaveURL(MEETING_PATH);
  // 不開麥克風（沒有人說話就不會用到 Gemini）；鏡頭開著（測試畫面的音軌也會釋放）。
  await turnOffPreJoinMic(page);
  await joinFromPreJoin(page, "進出測試");

  const snapshots: Snapshot[] = [];
  for (let cycle = 0; cycle < CYCLES; cycle++) {
    if (cycle > 0) {
      await page.getByRole("button", { name: "重新加入" }).click();
      await expect(controlButton(page, "退出通話")).toBeVisible();
    }
    await expect(page.locator('[data-testid="participant-tile"][data-local] video')).toBeVisible();
    await chooseLanguage(page, LANGUAGES[cycle % LANGUAGES.length]);
    await controlButton(page, "會議詳細資料").click();
    await expect(page.getByRole("complementary", { name: "會議詳細資料" })).toBeVisible();
    await page.keyboard.press("Escape");
    await page.waitForTimeout(1_000);
    await controlButton(page, "退出通話").click();
    await expect(page.getByRole("heading", { name: "你已離開會議" })).toBeVisible();
    await page.waitForTimeout(1_500);
    snapshots.push(await measure(page, cdp));
  }

  await test.info().attach("cleanup-snapshots.json", {
    body: JSON.stringify(snapshots, null, 2),
    contentType: "application/json",
  });
  console.log(`進出 ${CYCLES} 次的資源：${JSON.stringify(snapshots)}`);

  for (const snapshot of snapshots) {
    expect(snapshot.openPeerConnections).toBe(0);
    expect(snapshot.liveMediaTracks).toBe(0);
    expect(snapshot.audioElements).toBe(0);
    expect(snapshot.videoElements).toBe(0);
  }
  const first = snapshots[0];
  const last = snapshots[snapshots.length - 1];
  // JS heap 會因為瀏覽器編譯程式碼、樣式快取慢慢多一點（不是物件留著），所以給 5 MB；
  // 事件監聽一次都不能累積（livekit-client 2.19.0 原本每次進出留下 4 個，見 patches/）。
  expect(last.heapMB - first.heapMB, "JS 記憶體增加（MB）").toBeLessThan(5);
  expect(last.nodes - first.nodes, "DOM 節點增加").toBeLessThan(200);
  expect(last.listeners - first.listeners, "事件監聽增加").toBeLessThanOrEqual(8);
});
