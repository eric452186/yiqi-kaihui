import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  MEETING_PATH,
  backgroundColor,
  controlButton,
  expectVideoPlaying,
  joinFromPreJoin,
  listParticipants,
  remoteAudioPeak,
  tileOf,
} from "./helpers";

/**
 * 階段 2：兩個人（兩個獨立的瀏覽器設定檔＝一般視窗＋無痕視窗）進同一場會議。
 * Chrome 的假鏡頭是會動的綠色畫面，假麥克風播放模仿說話的聲音（playwright.config.ts）。
 */

const HOST = "主持人小美";
const GUEST = "來賓阿明";
const OFF_RED = "rgb(74, 33, 26)"; // 關閉中的麥克風／鏡頭按鈕深紅底（#4a211a，globals.css 的 --color-off）

test("兩個人用同一個會議代碼通話：看得到、聽得到，沒有翻譯 Agent 的格子", async ({ browser }) => {
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext();
  const host = await hostContext.newPage();
  const guest = await guestContext.newPage();
  let code = "";

  await test.step("首頁按「發起會議」→ 網址變成會議代碼、進入會前預覽", async () => {
    await host.goto("/");
    await host.getByRole("button", { name: "發起會議" }).click();
    await expect(host).toHaveURL(MEETING_PATH);
    code = MEETING_PATH.exec(new URL(host.url()).pathname)![1];
    await expect(host.getByRole("heading", { name: "準備好加入了嗎？" })).toBeVisible();
  });

  await test.step("會前預覽看得到自己的鏡頭；切換鏡頭與麥克風有效，重新整理後還記得", async () => {
    const preview = host.getByTestId("prejoin-preview");
    await expectVideoPlaying(host.getByTestId("prejoin-video"));

    const firstCamera = await preview.getAttribute("data-camera-device");
    await host.getByRole("button", { name: /^鏡頭：/ }).click();
    await host.getByRole("option", { name: "fake_device_1" }).click();
    await expect(preview).not.toHaveAttribute("data-camera-device", firstCamera ?? "");
    await expect(host.getByRole("button", { name: "鏡頭：fake_device_1" })).toBeVisible();
    await expectVideoPlaying(host.getByTestId("prejoin-video"));

    await host.getByRole("button", { name: /^麥克風：/ }).click();
    await host.getByRole("option", { name: "Fake Audio Input 1" }).click();
    await expect(preview).not.toHaveAttribute("data-mic-device", "default");
    await expect(host.getByRole("button", { name: "麥克風：Fake Audio Input 1" })).toBeVisible();

    await host.reload();
    await expect(host.getByRole("button", { name: "鏡頭：fake_device_1" })).toBeVisible();
    await expect(host.getByRole("button", { name: "麥克風：Fake Audio Input 1" })).toBeVisible();
    await expectVideoPlaying(host.getByTestId("prejoin-video"));
  });

  await test.step("名字空白時不能加入；加入後發起人看到「你的會議已準備就緒」", async () => {
    await host.getByLabel("你的名字").fill("");
    await expect(host.getByRole("button", { name: "立即加入" })).toBeDisabled();
    await joinFromPreJoin(host, HOST);
    const readyCard = host.getByRole("region", { name: "你的會議已準備就緒" });
    await expect(readyCard).toBeVisible();
    await expect(readyCard).toContainText(`localhost:3000/${code}`);
    // 只有自己在會議裡：自己的畫面放大在中間，沒有右下的小畫面。
    await expect(host.locator('[data-testid="participant-tile"][data-local]')).toBeVisible();
    await expect(host.getByTestId("self-view")).toHaveCount(0);
    const ownVideo = host.locator('[data-testid="participant-tile"][data-local] video');
    await expectVideoPlaying(ownVideo);
    // 進房後用的是會前預覽選的鏡頭。
    expect(await videoTrackLabel(ownVideo)).toBe("fake_device_1");
  });

  let copiedLink = "";
  await test.step("準備就緒卡片複製連結 → 顯示「已複製」", async () => {
    const readyCard = host.getByRole("region", { name: "你的會議已準備就緒" });
    await readyCard.getByRole("button", { name: "複製會議連結" }).click();
    await expect(readyCard.getByText("已複製")).toBeVisible();
    copiedLink = await host.evaluate(() => navigator.clipboard.readText());
    expect(copiedLink).toBe(`http://localhost:3000/${code}`);
  });

  await test.step("另一個人貼上連結加入同一場會議（看不到準備就緒卡片）", async () => {
    await guest.goto(copiedLink);
    await expectVideoPlaying(guest.getByTestId("prejoin-video"));
    await joinFromPreJoin(guest, GUEST);
    await expect(guest.getByRole("region", { name: "你的會議已準備就緒" })).toHaveCount(0);
  });

  await test.step("互相看得到對方的鏡頭畫面與名字；自己的小畫面在右下", async () => {
    await expectVideoPlaying(tileOf(host, GUEST).locator("video"));
    await expectVideoPlaying(tileOf(guest, HOST).locator("video"));
    await expect(host.getByTestId("self-view")).toBeVisible();
    await expect(guest.getByTestId("self-view")).toBeVisible();
    await expectVideoPlaying(host.getByTestId("self-view").locator("video"));
  });

  await test.step("翻譯 Agent 在房間裡，但畫面上沒有它的格子", async () => {
    await expect
      .poll(async () => (await listParticipants(code)).some((p) => p.isAgent), {
        message: "翻譯 Agent 沒有加入房間：請確認 pnpm run dev 有同時啟動 Agent",
        timeout: 30_000,
      })
      .toBe(true);
    const people = (await listParticipants(code)).filter((p) => !p.isAgent).map((p) => p.name);
    expect(people.sort()).toEqual([GUEST, HOST].sort());
    // 每個人的畫面上只有一個遠端格子（對方）＋自己的小畫面。
    await expect(host.getByTestId("participant-tile")).toHaveCount(1);
    await expect(guest.getByTestId("participant-tile")).toHaveCount(1);
  });

  await test.step("聽得到對方的聲音（原聲），說話的人有亮框", async () => {
    await expect.poll(() => remoteAudioPeak(guest), { timeout: 30_000 }).toBeGreaterThan(0.02);
    await expect.poll(() => remoteAudioPeak(host), { timeout: 30_000 }).toBeGreaterThan(0.02);
    await expect(tileOf(guest, HOST)).toHaveAttribute("data-speaking", "", { timeout: 30_000 });
  });

  await test.step("關掉麥克風：按鈕變深紅底，對方看到靜音圖示、亮框消失", async () => {
    await controlButton(host, "關閉麥克風").click();
    const micButton = controlButton(host, "開啟麥克風");
    await expect(micButton).toBeVisible();
    await expect.poll(() => backgroundColor(micButton)).toBe(OFF_RED);
    await expect(tileOf(guest, HOST).getByTestId("muted-badge")).toBeVisible();
    await expect(tileOf(guest, HOST)).not.toHaveAttribute("data-speaking");
    await expect(host.getByTestId("self-view").getByTestId("muted-badge")).toBeVisible();

    await micButton.click();
    await expect(controlButton(host, "關閉麥克風")).toBeVisible();
    await expect(tileOf(guest, HOST).getByTestId("muted-badge")).toHaveCount(0);
  });

  await test.step("關掉鏡頭：按鈕變深紅底，對方看到頭像；再打開畫面回來", async () => {
    await controlButton(host, "關閉鏡頭").click();
    const cameraButton = controlButton(host, "開啟鏡頭");
    await expect(cameraButton).toBeVisible();
    await expect.poll(() => backgroundColor(cameraButton)).toBe(OFF_RED);
    await expect(tileOf(guest, HOST).locator("video")).toHaveCount(0);
    await expect(host.getByTestId("self-view").locator("video")).toHaveCount(0);

    await cameraButton.click();
    await expectVideoPlaying(tileOf(guest, HOST).locator("video"));
  });

  await test.step("會議詳細資料面板：複製連結後顯示「已複製」", async () => {
    await controlButton(guest, "會議詳細資料").click();
    const panel = guest.getByRole("complementary", { name: "會議詳細資料" });
    await expect(panel).toContainText(`localhost:3000/${code}`);
    await panel.getByRole("button", { name: "複製加入資訊" }).click();
    await expect(panel.getByRole("button", { name: "已複製" })).toBeVisible();
    expect(await guest.evaluate(() => navigator.clipboard.readText())).toBe(copiedLink);
    await controlButton(guest, "會議詳細資料").click();
  });

  await test.step("斷線時顯示「正在重新連線」，網路恢復後自動回到會議", async () => {
    await guestContext.setOffline(true);
    // 瀏覽器一回報斷線就顯示提示（不用等 LiveKit 約 15 秒後才發現）。
    await expect(guest.getByTestId("notice-reconnecting")).toHaveText("連線中斷，正在重新連線…", {
      timeout: 5_000,
    });
    // 斷久一點，讓 LiveKit 也進入重新連線。
    await guest.waitForTimeout(20_000);
    await expect(guest.getByTestId("notice-reconnecting")).toBeVisible();
    await guestContext.setOffline(false);
    await expect(guest.getByTestId("notice-reconnected")).toHaveText("已重新連線", { timeout: 30_000 });
    await expect(guest.getByTestId("notice-reconnecting")).toHaveCount(0);
    await expect(guest.getByRole("heading", { name: "你已離開會議" })).toHaveCount(0);
    await expectVideoPlaying(tileOf(guest, HOST).locator("video"));
    await expectVideoPlaying(tileOf(host, GUEST).locator("video"));
    await expect.poll(() => remoteAudioPeak(guest), { timeout: 30_000 }).toBeGreaterThan(0.02);
  });

  await test.step("掛斷 → 離開頁；對方畫面上他的格子消失", async () => {
    await controlButton(guest, "退出通話").click();
    await expect(guest.getByRole("heading", { name: "你已離開會議" })).toBeVisible();
    await expect(tileOf(host, GUEST)).toHaveCount(0, { timeout: 30_000 });
    // 只剩自己：自己的畫面放大在中間。
    await expect(host.locator('[data-testid="participant-tile"][data-local]')).toBeVisible();
  });

  await test.step("「重新加入」回到同一場會議", async () => {
    await guest.getByRole("button", { name: "重新加入" }).click();
    await expect(controlButton(guest, "退出通話")).toBeVisible();
    await expect(guest).toHaveURL(new RegExp(`/${code}$`));
    await expectVideoPlaying(tileOf(host, GUEST).locator("video"));
    await expectVideoPlaying(tileOf(guest, HOST).locator("video"));
  });

  await test.step("「返回主畫面」回到首頁", async () => {
    await controlButton(guest, "退出通話").click();
    await guest.getByRole("link", { name: "返回主畫面" }).click();
    await expect(guest).toHaveURL("http://localhost:3000/");
    await controlButton(host, "退出通話").click();
    await expect(host.getByRole("heading", { name: "你已離開會議" })).toBeVisible();
  });

  await hostContext.close();
  await guestContext.close();
});

test("拒絕鏡頭和麥克風權限時，會前預覽顯示中文說明與重試方法", async ({ playwright }) => {
  // 另開一個沒有「自動允許權限」旗標的 Chrome，並把權限設成封鎖（等同在詢問視窗按「封鎖」）。
  const browser = await playwright.chromium.launch({
    channel: "chrome",
    args: ["--use-fake-device-for-media-stream"],
  });
  const context = await browser.newContext({ permissions: [], locale: "zh-TW" });
  const page = await context.newPage();
  await denyMediaPermissions(page);
  await page.goto("http://localhost:3000/abc-defg-hij");

  const problem = page.getByTestId("media-problem");
  await expect(problem).toBeVisible();
  await expect(problem).toHaveAttribute("data-problem", "denied");
  await expect(problem).toContainText("無法使用鏡頭和麥克風");
  await expect(problem).toContainText("網址列左邊的網站設定圖示");
  await expect(problem).toContainText("「攝影機」和「麥克風」改成「允許」");
  await expect(page.getByTestId("prejoin-preview")).toContainText("無法使用鏡頭");
  await expect(page.getByRole("button", { name: /^鏡頭：/ })).toHaveAccessibleName("鏡頭：需要權限");
  // 沒有鏡頭和麥克風也能加入會議（名字填了就能按）。
  await page.getByLabel("你的名字").fill("沒有鏡頭的人");
  await expect(page.getByRole("button", { name: "立即加入" })).toBeEnabled();
  await browser.close();
});

async function videoTrackLabel(video: Locator): Promise<string | undefined> {
  return video.evaluate(
    (element: HTMLVideoElement) => (element.srcObject as MediaStream | null)?.getVideoTracks()[0]?.label,
  );
}

/** 把這個視窗（瀏覽器設定檔）的鏡頭／麥克風權限設成「封鎖」（Chrome DevTools Protocol）。 */
async function denyMediaPermissions(page: Page) {
  const session = await page.context().newCDPSession(page);
  const { targetInfo } = await session.send("Target.getTargetInfo");
  for (const name of ["camera", "microphone"]) {
    await session.send("Browser.setPermission", {
      permission: { name },
      setting: "denied",
      origin: "http://localhost:3000",
      browserContextId: targetInfo.browserContextId,
    });
  }
}
