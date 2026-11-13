import { expect, test } from "@playwright/test";
import { writeSpokenWav } from "./fakeAudio";
import {
  MEETING_PATH,
  agentTrackNames,
  captionSegments,
  captionsArea,
  chooseLanguage,
  controlButton,
  debugSpeaker,
  joinFromPreJoin,
  listParticipants,
  remoteAudioPeak,
  removeAgentFromRoom,
  startCaptionRecorder,
  stopCaptionRecorder,
  tileOf,
  turnOffPreJoinMic,
} from "./helpers";

/**
 * 階段 3：語言選擇與 AI 翻譯語音；階段 4：翻譯字幕（CLAUDE.md「語言規則」）。
 * A（繁體中文）用 macOS 合成的中文語音當麥克風；B（日文）、C（原文）不開麥克風，用 ?debug=1 看聽音狀態。
 * 會連真的 LiveKit Cloud、本機翻譯 Agent 與 Gemini（用到少量 Gemini 免費額度）。
 */

const SPEAKER_A = "說中文的小美";
const LISTENER_B = "聽日文的健太";
const LISTENER_C = "聽原聲的阿明";
const A_CAPTION_LABEL = `${SPEAKER_A}（原文語言：中文）`;

const CHINESE_SPEECH =
  "大家好，今天我們來討論新產品的上市計畫。首先請大家看一下這一季的銷售數字，" +
  "和去年同期相比，營收成長了百分之二十。接下來，我們要決定下個月在哪些城市舉辦發表會，" +
  "也要確認每個城市需要多少工作人員。";

/** 日文假名（平假名、片假名）：字幕真的是日文。 */
const KANA = /[぀-ヿ]/;

test("A 說中文：B（日文）只聽 AI 譯音並看到日文字幕、C（原文）聽原聲沒有字幕；備援、改語言、記住語言", async ({
  browser,
  playwright,
}) => {
  test.setTimeout(420_000);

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
  // B 的視窗矮一點：3 段字幕一定超出字幕區高度，才看得出有沒有自動捲動。
  const bContext = await browser.newContext({ viewport: { width: 1280, height: 640 } });
  const cContext = await browser.newContext();
  const a = await aContext.newPage();
  const b = await bContext.newPage();
  const c = await cContext.newPage();
  let code = "";
  let aIdentity = "";
  let txA = "";

  await test.step("A 發起會議、開麥克風加入、選「繁體中文」→ 翻譯按鈕變蜂蜜黃", async () => {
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
    // 「翻譯自Z」的 Z＝Live Translate 偵測到的語言（第一段字幕到達後才知道，之前是「翻譯中」）。
    const chip = tileOf(b, SPEAKER_A).getByTestId("translation-chip");
    await expect(chip).toHaveAttribute("data-state", "translating");
    await expect(chip).toContainText("翻譯自中文", { timeout: 45_000 });
    // Gemini 約 3–6 秒後開始出聲。
    await expect.poll(() => remoteAudioPeak(b), { timeout: 45_000 }).toBeGreaterThan(0.02);
    // 沒訂閱 A 的原聲，也知道 A 正在說話（亮框）。
    await expect(tileOf(b, SPEAKER_A)).toHaveAttribute("data-speaking", "", { timeout: 20_000 });
  });

  await test.step("B：看到日文字幕，名字列「A（原文語言：中文）」", async () => {
    await expect(captionsArea(b)).toBeVisible();
    await expect(b.getByRole("region", { name: "翻譯字幕" })).toBeVisible();
    const first = b.getByTestId("caption-segment").first();
    await expect(first).toBeVisible({ timeout: 30_000 });
    await expect(first.getByTestId("caption-speaker")).toHaveText(A_CAPTION_LABEL);
    await expect(first).toHaveAttribute("data-source-lang", "zh");
    await expect(b.getByTestId("caption-text").filter({ hasText: KANA }).first()).toBeVisible();
  });

  await test.step("字幕隨著說話逐步出現、一句結束後換新一段，最多 3 段並自動捲動", async () => {
    await startCaptionRecorder(b);
    await b.waitForTimeout(24_000);
    const samples = await stopCaptionRecorder(b);
    expect(samples.length).toBeGreaterThan(80);

    // 最多 3 段：有達到 3 段，從來沒有超過；看過的段落超過 3 段（舊的被丟掉）。
    expect(Math.max(...samples.map((sample) => sample.segments.length))).toBe(3);
    const lengthsById = new Map<string, Set<number>>();
    for (const sample of samples) {
      for (const segment of sample.segments) {
        if (!lengthsById.has(segment.id)) lengthsById.set(segment.id, new Set());
        lengthsById.get(segment.id)!.add(segment.text.length);
      }
    }
    expect(lengthsById.size).toBeGreaterThan(3);

    // 逐步出現：同一段的文字在不同時間點越來越長（同一句分段到達時接在同一行）。
    expect([...lengthsById.values()].some((lengths) => lengths.size >= 2)).toBe(true);

    // 一句結束後換新一段：只有最後一段可能還沒結束，前面的都已經結束；結束的段落以句號等結尾。
    const finished = new Map<string, string>();
    for (const sample of samples) {
      sample.segments.slice(0, -1).forEach((segment) => {
        expect(segment.final, `「${segment.text}」後面已經有新的一段，它應該已經結束`).toBe(true);
      });
      for (const segment of sample.segments) {
        expect(segment.label).toBe(A_CAPTION_LABEL);
        if (segment.final) finished.set(segment.id, segment.text);
      }
    }
    const sentences = [...finished.values()].filter((text) => /[。！？]$/.test(text));
    expect(sentences.length).toBeGreaterThan(0);
    // 字幕是日文（一段剛開始時可能只有漢字，所以看已經結束的句子）。
    const japanese = sentences.filter((text) => KANA.test(text));
    expect(japanese.length / sentences.length).toBeGreaterThanOrEqual(0.8);

    // 自動捲動：字幕超出字幕區高度時，畫面停在最下面（最新的字幕）。
    const overflowing = samples.filter((sample) => sample.scrollHeight > sample.clientHeight + 2);
    expect(overflowing.length).toBeGreaterThan(0);
    const atBottom = overflowing.filter(
      (sample) => sample.scrollTop + sample.clientHeight >= sample.scrollHeight - 2,
    );
    expect(atBottom.length / overflowing.length).toBeGreaterThan(0.8);
    await expect
      .poll(() =>
        captionsArea(b).evaluate(
          (element) => element.scrollTop + element.clientHeight >= element.scrollHeight - 2,
        ),
      )
      .toBe(true);
  });

  await test.step("C（原文）：只聽 A 的原聲，沒有翻譯標籤、沒有字幕區", async () => {
    await expect(debugSpeaker(c, aIdentity)).toHaveAttribute("data-listening", "original");
    await expect(c.getByTestId("debug-panel")).toHaveAttribute(
      "data-subscribed-audio",
      `mic:${aIdentity}`,
      { timeout: 15_000 },
    );
    await expect(tileOf(c, SPEAKER_A).getByTestId("translation-chip")).toHaveCount(0);
    await expect(captionsArea(c)).toHaveCount(0);
    await expect(c.getByRole("region", { name: "翻譯字幕" })).toHaveCount(0);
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

  await test.step("網站自動把翻譯 Agent 叫回來（階段 5）：tx 音軌出現後，B 自動切回 AI 譯音", async () => {
    // 不用手動派送：Agent 不在房間約 10 秒後，會議中的網頁請 POST /api/translator 派回來。
    await expect
      .poll(async () => (await listParticipants(code)).some((p) => p.isAgent), {
        message: "翻譯 Agent 沒有被自動叫回",
        timeout: 45_000,
      })
      .toBe(true);
    await expect(debugSpeaker(b, aIdentity)).toHaveAttribute("data-listening", "translation", {
      timeout: 45_000,
    });
    await expect(b.getByTestId("debug-panel")).toHaveAttribute("data-subscribed-audio", txA, {
      timeout: 15_000,
    });
    await expect(tileOf(b, SPEAKER_A).getByTestId("translation-chip")).toContainText("翻譯自中文");
  });

  await test.step("B 改選繁體中文：A 說中文時沒有字幕、聽原聲；改回日文後字幕恢復", async () => {
    await chooseLanguage(b, "繁體中文");
    await expect(debugSpeaker(b, aIdentity)).toHaveAttribute("data-listening", "original");
    await expect(b.getByTestId("debug-panel")).toHaveAttribute(
      "data-subscribed-audio",
      `mic:${aIdentity}`,
      { timeout: 15_000 },
    );
    await expect(tileOf(b, SPEAKER_A).getByTestId("translation-chip")).toHaveCount(0);
    // 選了語言所以字幕區還在，但同語言的人說話沒有字幕（日文字幕也清掉了）。
    await expect(captionsArea(b)).toBeVisible();
    await expect(b.getByTestId("caption-segment")).toHaveCount(0);
    await expect.poll(() => remoteAudioPeak(b), { timeout: 15_000 }).toBeGreaterThan(0.02);
    await b.waitForTimeout(8_000);
    await expect(b.getByTestId("caption-segment")).toHaveCount(0);

    await chooseLanguage(b, "日文");
    await expect(debugSpeaker(b, aIdentity)).toHaveAttribute("data-listening", "translation", {
      timeout: 45_000,
    });
    await expect(b.getByTestId("caption-segment").first()).toBeVisible({ timeout: 45_000 });
    await expect(b.getByTestId("caption-text").filter({ hasText: KANA }).first()).toBeVisible();
    await expect(tileOf(b, SPEAKER_A).getByTestId("translation-chip")).toContainText("翻譯自中文");
  });

  await test.step("A 改選日文：B 改聽 A 的原聲、標籤消失、字幕不再增加；Agent 約 10 秒後關掉這條翻譯", async () => {
    await chooseLanguage(a, "日文");
    await expect(debugSpeaker(b, aIdentity)).toHaveAttribute("data-lang", "ja");
    await expect(debugSpeaker(b, aIdentity)).toHaveAttribute("data-listening", "original");
    // Agent 會把 tx:A:ja 多留 10 秒（寬限），那段時間它送的日文字幕不顯示（B 已經在聽原聲）。
    const before = await captionSegments(b);
    await expect(b.getByTestId("debug-panel")).toHaveAttribute(
      "data-subscribed-audio",
      `mic:${aIdentity}`,
      { timeout: 15_000 },
    );
    await expect(tileOf(b, SPEAKER_A).getByTestId("translation-chip")).toHaveCount(0);
    await expect.poll(() => remoteAudioPeak(b), { timeout: 15_000 }).toBeGreaterThan(0.02);
    await b.waitForTimeout(6_000);
    const after = await captionSegments(b);
    expect(after.map((segment) => [segment.id, segment.text])).toEqual(
      before.map((segment) => [segment.id, segment.text]),
    );
    // 不再聽 A 的 AI 譯音：A 還沒結束的那段也結束了。
    expect(after.every((segment) => segment.final)).toBe(true);
    await expect.poll(() => agentTrackNames(code), { timeout: 30_000 }).not.toContain(txA);
  });

  await test.step("B 重新整理後再加入：語言仍是日文", async () => {
    await b.reload();
    await joinFromPreJoin(b, LISTENER_B);
    await expect(controlButton(b, "語音翻譯")).toHaveAttribute("data-variant", "active");
    await expect(captionsArea(b)).toBeVisible();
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
