import { expect, test } from "@playwright/test";
import {
  controlButton,
  focusedLabel,
  joinFromPreJoin,
  randomMeetingCode,
  turnOffPreJoinMic,
} from "./helpers";

/**
 * 階段 5：介面精修。鍵盤操作（Enter 送出、Tab 移動、打開面板焦點移進去、Esc 關閉面板並回到原本的
 * 按鈕，下拉選單開著時 Esc 先關選單）與滑鼠提示文字（Meet 風格，停 0.5 秒或鍵盤聚焦時出現）。
 */

test("鍵盤：首頁與會前預覽按 Enter 送出；Tab 到按鈕、Enter 打開面板、Esc 關閉並回到按鈕", async ({ page }) => {
  const code = randomMeetingCode();
  await page.goto("/");
  const codeInput = page.getByLabel("輸入會議代碼或連結");
  await codeInput.fill(code);
  await codeInput.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/${code}$`));

  await turnOffPreJoinMic(page);
  const nameField = page.getByLabel("你的名字");
  await nameField.fill("鍵盤測試");
  await nameField.press("Enter");
  await expect(controlButton(page, "退出通話")).toBeVisible();

  // Tab 移動到「語音翻譯」：鍵盤聚焦時馬上出現提示文字。
  let label: string | null = null;
  for (let i = 0; i < 30 && label !== "語音翻譯"; i++) {
    await page.keyboard.press("Tab");
    label = await focusedLabel(page);
  }
  expect(label).toBe("語音翻譯");
  await expect(page.getByTestId("tooltip").filter({ hasText: "語音翻譯" })).toBeVisible();

  // Enter 打開面板，焦點移進面板（標題給螢幕閱讀器念），下一個 Tab 是關閉鈕。
  await page.keyboard.press("Enter");
  const panel = page.getByRole("complementary", { name: "語音翻譯" });
  await expect(panel).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toBe("ASIDE");
  await page.keyboard.press("Tab");
  expect(await focusedLabel(page)).toBe("關閉");

  // 下拉選單開著時，Esc 先關選單（面板還在）；再按一次 Esc 才關面板。
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("listbox", { name: "你偏好的語言" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await expect(panel).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  expect(await focusedLabel(page)).toBe("語音翻譯");

  // 會議詳細資料：一樣用 Esc 關閉，焦點回到它的按鈕。
  await page.keyboard.press("Tab"); // 掛斷
  await page.keyboard.press("Tab"); // 會議詳細資料
  expect(await focusedLabel(page)).toBe("會議詳細資料");
  await page.keyboard.press("Enter");
  const details = page.getByRole("complementary", { name: "會議詳細資料" });
  await expect(details).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(details).toHaveCount(0);
  expect(await focusedLabel(page)).toBe("會議詳細資料");

  // 用滑鼠點關閉鈕關面板也可以。
  await controlButton(page, "語音翻譯").click();
  await panel.getByRole("button", { name: "關閉" }).click();
  await expect(panel).toHaveCount(0);

  await controlButton(page, "退出通話").click();
  await expect(page.getByRole("heading", { name: "你已離開會議" })).toBeVisible();
});

test("滑鼠提示文字：停在只有圖示的按鈕上會出現名稱，移開就消失；沒有瀏覽器原生的提示", async ({ page }) => {
  const code = randomMeetingCode();
  await page.goto(`/${code}`);

  // 會前預覽：鏡頭圓鈕、裝置選單（顯示完整名稱）。
  await page.getByRole("button", { name: "關閉鏡頭", exact: true }).hover();
  await expect(page.getByTestId("tooltip").filter({ hasText: "關閉鏡頭" })).toBeVisible();
  await page.getByRole("button", { name: /^鏡頭：/ }).hover();
  await expect(page.getByTestId("tooltip").filter({ hasText: /^鏡頭：/ })).toBeVisible();
  await page.mouse.move(2, 2);
  await expect(page.getByTestId("tooltip")).toHaveCount(0);

  await turnOffPreJoinMic(page);
  await joinFromPreJoin(page, "提示測試");

  for (const name of ["開啟麥克風", "關閉鏡頭", "語音翻譯", "退出通話", "會議詳細資料"]) {
    await controlButton(page, name).hover();
    await expect(page.getByTestId("tooltip").filter({ hasText: name })).toBeVisible();
    await page.mouse.move(2, 2);
    await expect(page.getByTestId("tooltip")).toHaveCount(0);
  }
  // Esc 也能關掉提示（不用移開滑鼠）。
  await controlButton(page, "語音翻譯").hover();
  await expect(page.getByTestId("tooltip")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("tooltip")).toHaveCount(0);

  // 按鈕的名稱在 aria-label，不再用 title（避免同時出現兩個提示）。
  expect(await page.locator("button[title]").count()).toBe(0);

  await controlButton(page, "退出通話").click();
  await expect(page.getByRole("heading", { name: "你已離開會議" })).toBeVisible();
});
