import { createHash } from "node:crypto";
import { copyFileSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { writeSpokenWav } from "../e2e/fakeAudio";
import {
  MEETING_PATH,
  agentTrackNames,
  chooseLanguage,
  controlButton,
  debugSpeaker,
  joinFromPreJoin,
  lastCaptionId,
  listParticipants,
  remoteAudioPeak,
  tileOf,
  turnOffPreJoinCamera,
  turnOffPreJoinMic,
} from "../e2e/helpers";

/**
 * 階段 5 驗收 2（`pnpm test:bad-key`，不在 test:web 裡：會暫時改動 translator/.env.local）：
 * Gemini 金鑰改錯 → 會議照常，聽者改聽原聲並看到「無法翻譯」；改回後自動恢復。
 *
 * 講者 A 關著鏡頭（使用者 2026-11-11 親自驗收時的情況：聽譯音的人沒有訂閱 A 的任何影音，
 * LiveKit 不會告訴他們 A 在說話，備援不能靠「講者開口」）。測兩種順序：
 * 1. 翻譯進行中把金鑰改錯：Agent 撤下譯音；
 * 2. A 靜音超過 10 秒（翻譯已關閉）後金鑰改錯，A 再開麥克風：譯音從沒出現。
 *
 * 金鑰只在記憶體裡處理、從不印出：先完整備份檔案，只在金鑰最後加一個字，測完一定從備份還原，
 * 並比對還原後的檔案和原本一模一樣（雜湊值）才刪除備份。Agent 每 2 秒重讀這個檔（不用重開）。
 */

const ENV_FILE = "translator/.env.local";
const BACKUP = "translator/.env.local.stage5-backup";

const SPEAKER_A = "說中文的小美";
const LISTENER_B = "聽日文的健太";
const CHINESE_SPEECH =
  "大家好，今天我們來討論新產品的上市計畫。首先請大家看一下這一季的銷售數字，" +
  "和去年同期相比，營收成長了百分之二十。接下來，我們要決定下個月在哪些城市舉辦發表會。";

function fingerprint(file: string): string {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

/** 在 GEMINI_API_KEY 的值最後加一個字（引號內也可以）。 */
function breakGeminiKey() {
  const text = readFileSync(ENV_FILE, "utf8");
  let changed = false;
  const next = text.replace(/^(\s*GEMINI_API_KEY\s*=\s*)(.*?)\s*$/m, (_line, prefix: string, value: string) => {
    if (!value) return `${prefix}${value}`;
    changed = true;
    return `${prefix}${value.replace(/(["']?)$/, "x$1")}`;
  });
  if (!changed) throw new Error(`${ENV_FILE} 沒有填 GEMINI_API_KEY`);
  writeFileSync(ENV_FILE, next);
}

/** 從備份還原金鑰檔並比對雜湊值；keepBackup＝false 時比對成功才刪除備份。 */
function restoreFromBackup(expected: string | null, keepBackup = false) {
  copyFileSync(BACKUP, ENV_FILE);
  if (expected !== null && fingerprint(ENV_FILE) !== expected) {
    throw new Error(`還原後的 ${ENV_FILE} 和備份不一樣（備份留在 ${BACKUP}）`);
  }
  if (!keepBackup) rmSync(BACKUP);
}

test.beforeAll(() => {
  // 上次測試中途被中斷：先用留下的備份還原。
  if (existsSync(BACKUP)) restoreFromBackup(null);
});

test("Gemini 金鑰改錯（講者關鏡頭）：會議照常，改聽原聲並看到「無法翻譯」；改回後恢復", async ({
  browser,
  playwright,
}) => {
  test.setTimeout(420_000);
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
  await joinFromPreJoin(b, LISTENER_B);
  await chooseLanguage(b, "日文");
  await expect
    .poll(async () => (await listParticipants(code)).some((p) => p.isAgent), { timeout: 30_000 })
    .toBe(true);
  const aIdentity = (await listParticipants(code)).find((p) => p.name === SPEAKER_A)!.identity;
  const txA = `tx:${aIdentity}:ja`;
  const chip = tileOf(b, SPEAKER_A).getByTestId("translation-chip");
  const debugPanel = b.getByTestId("debug-panel");
  await expect(debugSpeaker(b, aIdentity)).toHaveAttribute("data-listening", "translation", { timeout: 45_000 });
  await expect(tileOf(b, SPEAKER_A).locator("video")).toHaveCount(0); // A 關著鏡頭

  /** B 改聽 A 的原聲、看到「無法翻譯」，而且不是因為 Agent 不在房間。 */
  const expectFallback = async (timeout: number) => {
    await expect(debugSpeaker(b, aIdentity)).toHaveAttribute("data-listening", "fallback", { timeout });
    await expect(debugPanel).toHaveAttribute("data-agent-present", "true");
    await expect(chip).toContainText("無法翻譯");
    await expect(debugPanel).toHaveAttribute("data-subscribed-audio", `mic:${aIdentity}`);
    await expect.poll(() => remoteAudioPeak(b), { timeout: 15_000 }).toBeGreaterThan(0.02);
  };
  /** 金鑰改回後：譯音與字幕自動恢復。 */
  const expectRecovered = async () => {
    await expect.poll(() => agentTrackNames(code), { timeout: 30_000 }).toContain(txA);
    await expect(debugSpeaker(b, aIdentity)).toHaveAttribute("data-listening", "translation", { timeout: 30_000 });
    await expect(debugPanel).toHaveAttribute("data-subscribed-audio", txA, { timeout: 15_000 });
    const before = await lastCaptionId(b);
    await expect.poll(() => lastCaptionId(b), { timeout: 45_000 }).not.toBe(before);
    await expect(chip).toContainText("翻譯自中文");
  };

  const original = fingerprint(ENV_FILE);
  copyFileSync(ENV_FILE, BACKUP);
  try {
    await test.step("翻譯進行中把金鑰改錯：Agent 撤下譯音，B 改聽 A 的原聲並看到「無法翻譯」", async () => {
      breakGeminiKey();
      await expect.poll(() => agentTrackNames(code), { timeout: 30_000 }).not.toContain(txA);
      await expectFallback(20_000);
      // 會議照常：沒有被踢出；而且不會一直重試又失敗（備援維持）。
      await b.waitForTimeout(10_000);
      await expect(debugSpeaker(b, aIdentity)).toHaveAttribute("data-listening", "fallback");
      await expect(b.getByRole("heading", { name: "你已離開會議" })).toHaveCount(0);
    });

    await test.step("金鑰改回：譯音與字幕自動恢復", async () => {
      restoreFromBackup(original, true);
      await expectRecovered();
    });

    await test.step("A 靜音超過 10 秒：翻譯關閉，B 沒有聲音也沒有「無法翻譯」", async () => {
      await controlButton(a, "關閉麥克風").click();
      await expect(tileOf(b, SPEAKER_A).getByTestId("muted-badge")).toBeVisible({ timeout: 15_000 });
      await expect.poll(() => agentTrackNames(code), { timeout: 30_000 }).not.toContain(txA);
      await expect(debugSpeaker(b, aIdentity)).toHaveAttribute("data-listening", "waiting");
      await expect(chip).toHaveCount(0);
    });

    await test.step("金鑰改錯後 A 才開麥克風：譯音從沒出現，B 約 5 秒後改聽原聲＋「無法翻譯」", async () => {
      breakGeminiKey();
      await b.waitForTimeout(3_000); // Agent 每 2 秒重讀金鑰
      await controlButton(a, "開啟麥克風").click();
      const unmutedAt = Date.now();
      await expectFallback(12_000);
      expect(Date.now() - unmutedAt).toBeGreaterThan(3_000); // 等滿 5 秒才改播，不是馬上
      await expect(agentTrackNames(code)).resolves.not.toContain(txA);
    });
  } finally {
    restoreFromBackup(original);
  }

  await test.step("金鑰再改回：譯音與字幕自動恢復", async () => {
    await expectRecovered();
  });

  for (const page of [a, b]) {
    await controlButton(page, "退出通話").click();
  }
  await aContext.close();
  await bContext.close();
  await speakerBrowser.close();
});
