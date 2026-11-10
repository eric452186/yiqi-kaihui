import { expect, test } from "@playwright/test";
import { writeSpokenWav } from "./fakeAudio";
import {
  MEETING_PATH,
  agentTrackNames,
  chooseLanguage,
  controlButton,
  debugSpeaker,
  dispatchTranslator,
  joinFromPreJoin,
  listParticipants,
  remoteAudioPeak,
  removeAgentFromRoom,
  tileOf,
  turnOffPreJoinMic,
} from "./helpers";

/**
 * 階段 3：語言選擇與 AI 翻譯語音（CLAUDE.md「語言規則」）。
 * A（繁體中文）用 macOS 合成的中文語音當麥克風；B（日文）、C（原文）不開麥克風，用 ?debug=1 看聽音狀態。
 * 會連真的 LiveKit Cloud、本機翻譯 Agent 與 Gemini（用到少量 Gemini 免費額度）。
 */

const SPEAKER_A = "說中文的小美";
const LISTENER_B = "聽日文的健太";
const LISTENER_C = "聽原聲的阿明";

const CHINESE_SPEECH =
  "大家好，今天我們來討論新產品的上市計畫。首先請大家看一下這一季的銷售數字，" +
  "和去年同期相比，營收成長了百分之二十。接下來，我們要決定下個月在哪些城市舉辦發表會，" +
  "也要確認每個城市需要多少工作人員。";

test("A 說中文：B（日文）只聽 AI 譯音、C（原文）聽原聲；Agent 不在時備援、改語言、記住語言", async ({
  browser,
  playwright,
}) => {
  test.setTimeout(360_000);

  // A 用獨立的 Chrome（假麥克風播放中文語音）；B、C 用設定檔的 Chrome（不開麥克風）。
  const chineseSpeech = writeSpokenWav(CHINESE_SPEECH, "Meijia", "yiqi-e2e-zh.wav");
  const speakerBrowser = await playwright.chromium.launch({
    channel: "chrome",
    args: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      `--use-file-for-fake-audio-capture=${chineseSpeech}`,
    ],
  });
  const aContext = await speakerBrowser.newContext({
    baseURL: "http://localhost:3000",
    locale: "zh-TW",
    viewport: { width: 1280, height: 800 },
    permissions: ["camera", "microphone"],
  });
  const bContext = await browser.newContext();
  const cContext = await browser.newContext();
  const a = await aContext.newPage();
  const b = await bContext.newPage();
  const c = await cContext.newPage();
  let code = "";
  let aIdentity = "";
  let txA = "";

  await test.step("A 發起會議、開麥克風加入、選「繁體中文」→ 翻譯按鈕變淡藍", async () => {
    await a.goto("/");
    await a.getByRole("button", { name: "發起會議" }).click();
    await expect(a).toHaveURL(MEETING_PATH);
    code = MEETING_PATH.exec(new URL(a.url()).pathname)![1];
    await joinFromPreJoin(a, SPEAKER_A);
    await expect(controlButton(a, "語音翻譯")).toHaveAttribute("data-variant", "default");
    await chooseLanguage(a, "繁體中文");
    await expect(controlButton(a, "語音翻譯")).toHaveAttribute("data-variant", "active");
  });

  await test.step("B（日文）、C（原文）不開麥克風加入", async () => {
    for (const [page, name] of [
      [b, LISTENER_B],
      [c, LISTENER_C],
    ] as const) {
      await page.goto(`/${code}?debug=1`);
      await turnOffPreJoinMic(page);
      await joinFromPreJoin(page, name);
      await expect(page.getByTestId("debug-panel")).toBeVisible();
    }
    await chooseLanguage(b, "日文");
    await expect(controlButton(b, "語音翻譯")).toHaveAttribute("data-variant", "active");
    await expect(controlButton(c, "語音翻譯")).toHaveAttribute("data-variant", "default");

    await expect
      .poll(async () => (await listParticipants(code)).some((p) => p.isAgent), {
        message: "翻譯 Agent 沒有加入房間：請確認 pnpm run dev 有同時啟動 Agent",
        timeout: 30_000,
      })
      .toBe(true);
    aIdentity = (await listParticipants(code)).find((p) => p.name === SPEAKER_A)!.identity;
    txA = `tx:${aIdentity}:ja`;
    // 每個人的 lang 都寫進了 participant attributes（除錯面板顯示的是別人看到的值）。
    await expect(debugSpeaker(b, aIdentity)).toHaveAttribute("data-lang", "zh-Hant");
    await expect(debugSpeaker(c, aIdentity)).toHaveAttribute("data-lang", "zh-Hant");
    await expect(c.getByTestId("debug-panel")).toContainText(`${LISTENER_C}｜lang=none`);
  });

  await test.step("B：只播 tx:A:ja 的 AI 譯音、不訂閱 A 的原聲，A 的格子顯示「翻譯自中文」", async () => {
    await expect(debugSpeaker(b, aIdentity)).toHaveAttribute("data-listening", "translation", {
      timeout: 30_000,
    });
    await expect(debugSpeaker(b, aIdentity)).toHaveAttribute("data-track", txA);
    await expect(b.getByTestId("debug-panel")).toHaveAttribute("data-subscribed-audio", txA, {
      timeout: 15_000,
    });
    const chip = tileOf(b, SPEAKER_A).getByTestId("translation-chip");
    await expect(chip).toContainText("翻譯自中文");
    await expect(chip).toHaveAttribute("data-state", "translating");
    // Gemini 約 3–6 秒後開始出聲。
    await expect.poll(() => remoteAudioPeak(b), { timeout: 45_000 }).toBeGreaterThan(0.02);
    // 沒訂閱 A 的原聲，也知道 A 正在說話（亮框）。
    await expect(tileOf(b, SPEAKER_A)).toHaveAttribute("data-speaking", "", { timeout: 20_000 });
  });

  await test.step("C（原文）：只聽 A 的原聲，沒有翻譯標籤", async () => {
    await expect(debugSpeaker(c, aIdentity)).toHaveAttribute("data-listening", "original");
    await expect(c.getByTestId("debug-panel")).toHaveAttribute(
      "data-subscribed-audio",
      `mic:${aIdentity}`,
      { timeout: 15_000 },
    );
    await expect(tileOf(c, SPEAKER_A).getByTestId("translation-chip")).toHaveCount(0);
    await expect.poll(() => remoteAudioPeak(c), { timeout: 30_000 }).toBeGreaterThan(0.02);
  });

  await test.step("翻譯 Agent 離開房間：B 在 5 秒內改聽 A 的原聲，看到「無法翻譯」", async () => {
    await removeAgentFromRoom(code);
    const removedAt = Date.now();
    await expect(debugSpeaker(b, aIdentity)).toHaveAttribute("data-listening", "fallback", {
      timeout: 5_000,
    });
    await expect(b.getByTestId("debug-panel")).toHaveAttribute(
      "data-subscribed-audio",
      `mic:${aIdentity}`,
      { timeout: 5_000 },
    );
    expect(Date.now() - removedAt).toBeLessThan(5_000);
    const chip = tileOf(b, SPEAKER_A).getByTestId("translation-chip");
    await expect(chip).toContainText("無法翻譯");
    await expect(chip).toHaveAttribute("data-state", "unavailable");
    await expect(b.getByTestId("debug-panel")).toHaveAttribute("data-agent-present", "false");
    await expect.poll(() => remoteAudioPeak(b), { timeout: 15_000 }).toBeGreaterThan(0.02);
  });

  await test.step("重新派送翻譯 Agent：tx 音軌出現後，B 自動切回 AI 譯音", async () => {
    await dispatchTranslator(code);
    await expect(debugSpeaker(b, aIdentity)).toHaveAttribute("data-listening", "translation", {
      timeout: 45_000,
    });
    await expect(b.getByTestId("debug-panel")).toHaveAttribute("data-subscribed-audio", txA, {
      timeout: 15_000,
    });
    await expect(tileOf(b, SPEAKER_A).getByTestId("translation-chip")).toContainText("翻譯自中文");
  });

  await test.step("A 改選日文：B 改聽 A 的原聲、標籤消失；Agent 約 10 秒後關掉這條翻譯", async () => {
    await chooseLanguage(a, "日文");
    await expect(debugSpeaker(b, aIdentity)).toHaveAttribute("data-lang", "ja");
    await expect(debugSpeaker(b, aIdentity)).toHaveAttribute("data-listening", "original");
    await expect(b.getByTestId("debug-panel")).toHaveAttribute(
      "data-subscribed-audio",
      `mic:${aIdentity}`,
      { timeout: 15_000 },
    );
    await expect(tileOf(b, SPEAKER_A).getByTestId("translation-chip")).toHaveCount(0);
    await expect.poll(() => remoteAudioPeak(b), { timeout: 15_000 }).toBeGreaterThan(0.02);
    await expect.poll(() => agentTrackNames(code), { timeout: 30_000 }).not.toContain(txA);
  });

  await test.step("B 重新整理後再加入：語言仍是日文", async () => {
    await b.reload();
    await joinFromPreJoin(b, LISTENER_B);
    await expect(controlButton(b, "語音翻譯")).toHaveAttribute("data-variant", "active");
    await controlButton(b, "語音翻譯").click();
    await expect(
      b.getByRole("complementary", { name: "語音翻譯" }).locator('button[aria-haspopup="listbox"]'),
    ).toContainText("日文");
    await expect(b.getByTestId("debug-panel")).toContainText(`${LISTENER_B}｜lang=ja`);
  });

  for (const page of [a, b, c]) {
    await controlButton(page, "退出通話").click();
    await expect(page.getByRole("heading", { name: "你已離開會議" })).toBeVisible();
  }
  await aContext.close();
  await bContext.close();
  await cContext.close();
  await speakerBrowser.close();
});
