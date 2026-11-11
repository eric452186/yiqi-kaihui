import { expect, test } from "@playwright/test";
import { writeSpokenWav } from "./fakeAudio";
import {
  MEETING_PATH,
  chooseLanguage,
  continueAgentProcesses,
  controlButton,
  debugSpeaker,
  joinFromPreJoin,
  listParticipants,
  remoteAudioPeak,
  stopAgentProcesses,
  tileOf,
  turnOffPreJoinCamera,
  turnOffPreJoinMic,
} from "./helpers";

/**
 * 講者關著鏡頭（使用者 2026-11-11 親自驗收時的情況，其他端對端測試的假鏡頭都開著）。
 *
 * LiveKit 伺服器只把「誰在說話」告訴有訂閱那個人任何一條影音的人。聽譯音的人不訂閱講者的原聲，
 * 講者又關著鏡頭時，就完全收不到「他在說話」。所以：
 * - 備援不能等「講者開口」：講者麥克風開著、5 秒內沒有譯音，就改播原聲並顯示「無法翻譯」；
 * - 說話亮框：正在聽某人的 AI 譯音時，譯音有聲音就亮框。
 */

const SPEAKER_A = "關鏡頭的小美";
const LISTENER_B = "聽譯音的健太";

const CHINESE_SPEECH =
  "大家好，今天我們來討論新產品的上市計畫。首先請大家看一下這一季的銷售數字，" +
  "和去年同期相比，營收成長了百分之二十。接下來，我們要決定下個月在哪些城市舉辦發表會，" +
  "也要確認每個城市需要多少工作人員。";

test("講者關鏡頭：聽譯音時有說話亮框；譯音一直不出現時約 5 秒後改播原聲並顯示「無法翻譯」", async ({
  browser,
  playwright,
}) => {
  test.setTimeout(300_000);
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
  await turnOffPreJoinCamera(a);
  await joinFromPreJoin(a, SPEAKER_A);
  await chooseLanguage(a, "繁體中文");

  await b.goto(`/${code}?debug=1`);
  await turnOffPreJoinMic(b);
  await turnOffPreJoinCamera(b);
  await joinFromPreJoin(b, LISTENER_B);
  await chooseLanguage(b, "日文");

  await expect
    .poll(async () => (await listParticipants(code)).some((p) => p.isAgent), {
      message: "翻譯 Agent 沒有加入房間：請確認 pnpm run dev 有同時啟動 Agent",
      timeout: 30_000,
    })
    .toBe(true);
  const aIdentity = (await listParticipants(code)).find((p) => p.name === SPEAKER_A)!.identity;
  const debugPanel = b.getByTestId("debug-panel");

  await test.step("B 只聽 A 的日文譯音；A 沒有鏡頭畫面，B 沒有訂閱 A 的任何影音", async () => {
    await expect(debugSpeaker(b, aIdentity)).toHaveAttribute("data-listening", "translation", {
      timeout: 45_000,
    });
    await expect(debugPanel).toHaveAttribute("data-subscribed-audio", `tx:${aIdentity}:ja`, {
      timeout: 15_000,
    });
    await expect(tileOf(b, SPEAKER_A).locator("video")).toHaveCount(0);
    await expect.poll(() => remoteAudioPeak(b), { timeout: 45_000 }).toBeGreaterThan(0.02);
    // 講者選了繁體中文：譯音一開始播就顯示「翻譯自中文」。
    await expect(tileOf(b, SPEAKER_A).getByTestId("translation-chip")).toContainText("翻譯自中文", {
      timeout: 45_000,
    });
  });

  await test.step("A 的譯音有聲音時，A 的格子有說話亮框", async () => {
    await expect
      .soft(tileOf(b, SPEAKER_A), "講者關鏡頭、我在聽他的譯音時沒有說話亮框")
      .toHaveAttribute("data-speaking", "", { timeout: 20_000 });
  });

  await test.step("翻譯 Agent 沒反應、B 改選韓文：譯音一直不出現 → 約 5 秒後改播原聲＋「無法翻譯」", async () => {
    // Agent 的行程暫停：它還在房間裡，但不會為韓文開新的翻譯（等同金鑰錯誤時譯音出不來）。
    const paused = stopAgentProcesses();
    try {
      await chooseLanguage(b, "韓文");
      const choseAt = Date.now();
      await expect(debugSpeaker(b, aIdentity)).toHaveAttribute("data-listening", "fallback", {
        timeout: 9_000,
      });
      // 不是「Agent 不在房間」那條立刻備援的路：Agent 還在，是等滿 5 秒才改播原聲。
      await expect(debugPanel).toHaveAttribute("data-agent-present", "true");
      expect(Date.now() - choseAt).toBeGreaterThan(3_000);
      const chip = tileOf(b, SPEAKER_A).getByTestId("translation-chip");
      await expect(chip).toContainText("無法翻譯");
      await expect(chip).toHaveAttribute("data-state", "unavailable");
      await expect(debugPanel).toHaveAttribute("data-subscribed-audio", `mic:${aIdentity}`, {
        timeout: 5_000,
      });
    } finally {
      continueAgentProcesses(paused);
    }
    await expect.poll(() => remoteAudioPeak(b), { timeout: 15_000 }).toBeGreaterThan(0.02);
  });

  await test.step("Agent 恢復：韓文譯音出現後自動切回 AI 譯音", async () => {
    await expect(debugSpeaker(b, aIdentity)).toHaveAttribute("data-listening", "translation", {
      timeout: 60_000,
    });
    await expect(debugSpeaker(b, aIdentity)).toHaveAttribute("data-track", `tx:${aIdentity}:ko`);
    await expect(debugPanel).toHaveAttribute("data-subscribed-audio", `tx:${aIdentity}:ko`, {
      timeout: 15_000,
    });
    await expect(tileOf(b, SPEAKER_A).getByTestId("translation-chip")).toContainText("翻譯自中文");
  });

  for (const page of [a, b]) {
    await controlButton(page, "退出通話").click();
    await expect(page.getByRole("heading", { name: "你已離開會議" })).toBeVisible();
  }
  await aContext.close();
  await bContext.close();
  await speakerBrowser.close();
});
