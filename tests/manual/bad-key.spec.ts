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
  turnOffPreJoinMic,
} from "../e2e/helpers";

/**
 * 階段 5 驗收 2（`pnpm test:bad-key`，不在 test:web 裡：會暫時改動 translator/.env.local）：
 * Gemini 金鑰改錯 → 會議照常，聽者改聽原聲並看到「無法翻譯」；改回後自動恢復。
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

function restoreFromBackup(expected: string | null) {
  copyFileSync(BACKUP, ENV_FILE);
  if (expected !== null && fingerprint(ENV_FILE) !== expected) {
    throw new Error(`還原後的 ${ENV_FILE} 和備份不一樣（備份留在 ${BACKUP}）`);
  }
  rmSync(BACKUP);
}

test.beforeAll(() => {
  // 上次測試中途被中斷：先用留下的備份還原。
  if (existsSync(BACKUP)) restoreFromBackup(null);
});

test("Gemini 金鑰改錯：會議照常，改聽原聲並看到「無法翻譯」；改回後恢復", async ({ browser, playwright }) => {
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
    permissions: ["camera", "microphone"],
  });
  const bContext = await browser.newContext();
  const a = await aContext.newPage();
  const b = await bContext.newPage();

  await a.goto("/");
  await a.getByRole("button", { name: "發起會議" }).click();
  await expect(a).toHaveURL(MEETING_PATH);
  const code = MEETING_PATH.exec(new URL(a.url()).pathname)![1];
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
  await expect(debugSpeaker(b, aIdentity)).toHaveAttribute("data-listening", "translation", { timeout: 45_000 });

  const original = fingerprint(ENV_FILE);
  copyFileSync(ENV_FILE, BACKUP);
  let restored = false;
  try {
    await test.step("金鑰改錯：Agent 撤下譯音，B 改聽 A 的原聲並看到「無法翻譯」", async () => {
      breakGeminiKey();
      await expect.poll(() => agentTrackNames(code), { timeout: 30_000 }).not.toContain(txA);
      await expect(debugSpeaker(b, aIdentity)).toHaveAttribute("data-listening", "fallback", { timeout: 20_000 });
      await expect(tileOf(b, SPEAKER_A).getByTestId("translation-chip")).toContainText("無法翻譯");
      await expect(b.getByTestId("debug-panel")).toHaveAttribute("data-subscribed-audio", `mic:${aIdentity}`);
      await expect.poll(() => remoteAudioPeak(b), { timeout: 15_000 }).toBeGreaterThan(0.02);
      // 會議照常：沒有被踢出、視訊還在；而且不會一直重試又失敗（備援維持）。
      await b.waitForTimeout(10_000);
      await expect(debugSpeaker(b, aIdentity)).toHaveAttribute("data-listening", "fallback");
      await expect(b.getByRole("heading", { name: "你已離開會議" })).toHaveCount(0);
    });
  } finally {
    restoreFromBackup(original);
    restored = true;
  }
  expect(restored).toBe(true);

  await test.step("金鑰改回：譯音與字幕自動恢復", async () => {
    await expect.poll(() => agentTrackNames(code), { timeout: 30_000 }).toContain(txA);
    await expect(debugSpeaker(b, aIdentity)).toHaveAttribute("data-listening", "translation", { timeout: 30_000 });
    await expect(b.getByTestId("debug-panel")).toHaveAttribute("data-subscribed-audio", txA, { timeout: 15_000 });
    const before = await lastCaptionId(b);
    await expect.poll(() => lastCaptionId(b), { timeout: 45_000 }).not.toBe(before);
    await expect(tileOf(b, SPEAKER_A).getByTestId("translation-chip")).toContainText("翻譯自");
  });

  for (const page of [a, b]) {
    await controlButton(page, "退出通話").click();
  }
  await aContext.close();
  await bContext.close();
  await speakerBrowser.close();
});
