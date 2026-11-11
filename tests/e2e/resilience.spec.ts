import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
  type PlaywrightWorkerArgs,
} from "@playwright/test";
import { writeSpokenWav } from "./fakeAudio";
import {
  MEETING_PATH,
  captionSegments,
  chooseLanguage,
  controlButton,
  debugSpeaker,
  expectVideoPlaying,
  freezePage,
  joinFromPreJoin,
  lastCaptionId,
  listParticipants,
  notice,
  pauseAgentProcesses,
  remoteAudioPeak,
  setPageHidden,
  simulateMicReplug,
  simulateMicUnplug,
  simulateWebRtcDown,
  tileOf,
  turnOffPreJoinMic,
} from "./helpers";

/**
 * 階段 5：網路斷掉、分頁切到背景／被凍結、麥克風被拔掉時，會議要有白話提示並自動恢復
 * （視訊、AI 譯音、字幕）。A 用 macOS 合成的中文語音說話（獨立的 Chrome），B 聽日文，C 聽原聲。
 * 會連真的 LiveKit Cloud、本機翻譯 Agent 與 Gemini。
 */

const SPEAKER_A = "說中文的小美";
const LISTENER_B = "聽日文的健太";
const LISTENER_C = "聽原聲的阿明";

const CHINESE_SPEECH =
  "大家好，今天我們來討論新產品的上市計畫。首先請大家看一下這一季的銷售數字，" +
  "和去年同期相比，營收成長了百分之二十。接下來，我們要決定下個月在哪些城市舉辦發表會，" +
  "也要確認每個城市需要多少工作人員。";

interface Meeting {
  code: string;
  aIdentity: string;
  a: Page;
  b: Page;
  aContext: BrowserContext;
  bContext: BrowserContext;
  closeAll: () => Promise<void>;
}

/** A 發起會議並說中文（繁體中文）、B 聽日文；兩邊都開 ?debug=1。等到 B 聽得到譯音、看得到字幕。 */
async function startMeeting(browser: Browser, playwright: PlaywrightWorkerArgs["playwright"]): Promise<Meeting> {
  const speech = writeSpokenWav(CHINESE_SPEECH, "Meijia", "yiqi-e2e-zh.wav");
  const speakerBrowser = await playwright.chromium.launch({
    channel: "chrome",
    args: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      `--use-file-for-fake-audio-capture=${speech}`,
    ],
  });
  const aContext = await speakerBrowser.newContext({
    baseURL: "http://localhost:3000",
    locale: "zh-TW",
    viewport: { width: 1280, height: 800 },
    permissions: ["camera", "microphone"],
  });
  const bContext = await browser.newContext();
  const a = await aContext.newPage();
  const b = await bContext.newPage();

  await a.goto("/");
  await a.getByRole("button", { name: "發起會議" }).click();
  await expect(a).toHaveURL(MEETING_PATH);
  const code = MEETING_PATH.exec(new URL(a.url()).pathname)![1];
  await a.goto(`/${code}?debug=1`);
  await joinFromPreJoin(a, SPEAKER_A);
  await chooseLanguage(a, "繁體中文");

  await b.goto(`/${code}?debug=1`);
  await turnOffPreJoinMic(b);
  await joinFromPreJoin(b, LISTENER_B);
  await chooseLanguage(b, "日文");

  await expect
    .poll(async () => (await listParticipants(code)).some((p) => p.isAgent), { timeout: 30_000 })
    .toBe(true);
  const aIdentity = (await listParticipants(code)).find((p) => p.name === SPEAKER_A)!.identity;
  await expectTranslating(b, aIdentity);

  return {
    code,
    aIdentity,
    a,
    b,
    aContext,
    bContext,
    closeAll: async () => {
      await aContext.close();
      await bContext.close();
      await speakerBrowser.close();
    },
  };
}

/** B 正在聽 A 的日文 AI 譯音：只訂閱 tx:A:ja、聽得到聲音、有新的字幕進來。 */
async function expectTranslating(page: Page, aIdentity: string, timeout = 45_000) {
  const tx = `tx:${aIdentity}:ja`;
  await expect(debugSpeaker(page, aIdentity)).toHaveAttribute("data-listening", "translation", { timeout });
  await expect(page.getByTestId("debug-panel")).toHaveAttribute("data-subscribed-audio", tx, { timeout });
  await expect.poll(() => remoteAudioPeak(page), { timeout }).toBeGreaterThan(0.02);
  const before = await lastCaptionId(page);
  await expect.poll(() => lastCaptionId(page), { timeout, message: "沒有新的字幕" }).not.toBe(before);
}

test("Wi-Fi 連著但沒網路、分頁切到背景／被凍結、強制重連、拔麥克風：都有提示並自動恢復", async ({
  browser,
  playwright,
}) => {
  test.setTimeout(480_000);
  const meeting = await startMeeting(browser, playwright);
  const { a, b, aIdentity } = meeting;

  await test.step("WebRTC 連線斷線（網路看起來連著其實不通）：約 2 秒後提示「正在重新連線」，恢復後消失", async () => {
    expect(await simulateWebRtcDown(b, true)).toBeGreaterThan(0);
    await expect(notice(b, "reconnecting")).toHaveText("連線中斷，正在重新連線…", { timeout: 5_000 });
    await simulateWebRtcDown(b, false);
    await expect(notice(b, "reconnecting")).toHaveCount(0, { timeout: 5_000 });
  });

  await test.step("分頁切到背景 30 秒再回來：譯音與字幕照常、沒有卡住的提示", async () => {
    await setPageHidden(b, true);
    expect(await b.evaluate(() => document.visibilityState)).toBe("hidden");
    await b.waitForTimeout(30_000);
    await setPageHidden(b, false);
    expect(await b.evaluate(() => document.visibilityState)).toBe("visible");
    await expect(notice(b, "reconnecting")).toHaveCount(0);
    await expectTranslating(b, aIdentity, 30_000);
  });

  await test.step("分頁被凍結 25 秒（程式完全暫停）：回來後會議照常，譯音與字幕繼續", async () => {
    await freezePage(b, 25_000);
    await expect(b.getByRole("heading", { name: "你已離開會議" })).toHaveCount(0);
    await expect(notice(b, "reconnecting")).toHaveCount(0, { timeout: 30_000 });
    await expectTranslating(b, aIdentity);
  });

  await test.step("在背景時瀏覽器讓會議斷線（凍結／離開頁面事件）：顯示重新連線，回到分頁就自動重新加入", async () => {
    const identityOf = () =>
      b.evaluate(
        () =>
          (window as unknown as { __yiqiDebug?: { room: { localParticipant: { identity: string } } } }).__yiqiDebug
            ?.room.localParticipant.identity ?? "",
      );
    const identityBefore = await identityOf();
    await setPageHidden(b, true);
    // 手機或省電模式凍結分頁時，瀏覽器發出 freeze 事件，livekit-client 收到就自己離開會議
    // （和自己按掛斷一樣是 CLIENT_INITIATED）。以前會卡在會議室、沒有提示也不會恢復。
    await b.evaluate(() => window.dispatchEvent(new Event("freeze")));
    await expect(notice(b, "reconnecting")).toHaveText("連線中斷，正在重新連線…", { timeout: 10_000 });
    await b.waitForTimeout(3_000);
    await expect(notice(b, "reconnecting")).toBeVisible(); // 還在背景：先不重新加入
    await expect(b.getByRole("heading", { name: "你已離開會議" })).toHaveCount(0);

    await setPageHidden(b, false);
    await expect(notice(b, "reconnected")).toHaveText("已重新連線", { timeout: 30_000 });
    await expect.poll(identityOf).not.toBe(identityBefore); // 重新加入＝新的連線
    await expect(controlButton(b, "語音翻譯")).toHaveAttribute("data-variant", "active");
    await expectTranslating(b, aIdentity);
    await expectVideoPlaying(tileOf(b, SPEAKER_A).locator("video"));
  });

  await test.step("強制完整重連（LiveKit 換新連線）：訂閱與譯音自動恢復", async () => {
    await b.evaluate(() =>
      (window as unknown as { __yiqiDebug: { room: import("livekit-client").Room } }).__yiqiDebug.room.simulateScenario(
        "full-reconnect",
      ),
    );
    await expectTranslating(b, aIdentity);
    await expect(notice(b, "reconnecting")).toHaveCount(0, { timeout: 30_000 });
  });

  await test.step("A 的麥克風被拔掉、還有別的麥克風：自動改用並提示", async () => {
    await simulateMicUnplug(a, true);
    await expect(notice(a, "device-audio")).toContainText("麥克風已中斷連線", { timeout: 10_000 });
    await expect(controlButton(a, "關閉麥克風")).toBeVisible();
    await expectTranslating(b, aIdentity);
  });

  await test.step("A 的麥克風被拔掉、沒有別的麥克風：按鈕變關閉＋提示；接回去後自動開啟", async () => {
    await simulateMicUnplug(a, false);
    await expect(notice(a, "device-audio")).toHaveText("找不到麥克風，接上後會自動開啟", { timeout: 10_000 });
    await expect(controlButton(a, "開啟麥克風")).toBeVisible();
    // B 那邊：A 靜音了（靜音圖示）。
    await expect(tileOf(b, SPEAKER_A).getByTestId("muted-badge")).toBeVisible({ timeout: 15_000 });

    await simulateMicReplug(a);
    await expect(notice(a, "device-audio")).toContainText("麥克風已重新開啟", { timeout: 10_000 });
    await expect(controlButton(a, "關閉麥克風")).toBeVisible();
    await expect(tileOf(b, SPEAKER_A).getByTestId("muted-badge")).toHaveCount(0, { timeout: 15_000 });
    await expectTranslating(b, aIdentity, 60_000);
  });

  for (const page of [a, b]) {
    await controlButton(page, "退出通話").click();
    await expect(page.getByRole("heading", { name: "你已離開會議" })).toBeVisible();
  }
  await meeting.closeAll();
});

test("整台電腦斷網 15 秒（大家離線＋翻譯 Agent 暫停）：提示重新連線，之後視訊、譯音、字幕自動恢復", async ({
  browser,
  playwright,
}) => {
  test.setTimeout(420_000);
  const meeting = await startMeeting(browser, playwright);
  const { a, b, aIdentity } = meeting;
  const cContext = await browser.newContext();
  const c = await cContext.newPage();
  await c.goto(`/${meeting.code}?debug=1`);
  await turnOffPreJoinMic(c);
  await joinFromPreJoin(c, LISTENER_C);
  await expect(c.getByTestId("debug-panel")).toHaveAttribute("data-subscribed-audio", `mic:${aIdentity}`, {
    timeout: 20_000,
  });
  const captionsBefore = (await captionSegments(b)).length;
  expect(captionsBefore).toBeGreaterThan(0);

  await test.step("關掉網路 15 秒（三個人都離線，跑翻譯 Agent 的行程也暫停）", async () => {
    const contexts = [meeting.aContext, meeting.bContext, cContext];
    for (const context of contexts) await context.setOffline(true);
    try {
      for (const page of [a, b, c]) {
        await expect(notice(page, "reconnecting")).toHaveText("連線中斷，正在重新連線…", { timeout: 5_000 });
      }
      await pauseAgentProcesses(b, 15);
    } finally {
      for (const context of contexts) await context.setOffline(false);
    }
  });

  await test.step("網路回來：提示消失，視訊、譯音、字幕自動恢復", async () => {
    for (const page of [a, b, c]) {
      await expect(notice(page, "reconnecting")).toHaveCount(0, { timeout: 60_000 });
      await expect(page.getByRole("heading", { name: "你已離開會議" })).toHaveCount(0);
    }
    await expectVideoPlaying(tileOf(b, SPEAKER_A).locator("video"));
    await expectTranslating(b, aIdentity, 120_000);
    await expect(c.getByTestId("debug-panel")).toHaveAttribute("data-subscribed-audio", `mic:${aIdentity}`);
    await expect.poll(() => remoteAudioPeak(c), { timeout: 30_000 }).toBeGreaterThan(0.02);
  });

  for (const page of [a, b, c]) {
    await controlButton(page, "退出通話").click();
    await expect(page.getByRole("heading", { name: "你已離開會議" })).toBeVisible();
  }
  await cContext.close();
  await meeting.closeAll();
});
