import { expect, test, type BrowserContext } from "@playwright/test";
import {
  joinFromPreJoin,
  listParticipants,
  randomMeetingCode,
  turnOffPreJoinCamera,
  turnOffPreJoinMic,
} from "./helpers";

/**
 * token API（POST /api/token）：房間＝會議代碼、identity＝隨機 UUID、name＝會前預覽的名字；
 * 保留範例的派送翻譯 Agent、每場上限 8 人、可以更新自己的 attributes。
 * JWT 的內容不用金鑰就能讀（只是讀，不驗簽章）。
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function decodeJwtPayload(token: string) {
  const payload = token.split(".")[1];
  return JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
}

test("token API：會議代碼當房間、UUID 當 identity、派送翻譯 Agent", async ({ request }) => {
  const response = await request.post("/api/token", {
    data: { room: "abc-defg-hij", name: "  陳怡君 " },
  });
  expect(response.status()).toBe(200);
  expect(response.headers()["cache-control"]).toContain("no-store");
  const { token, serverUrl } = await response.json();
  expect(serverUrl).toMatch(/^wss:\/\//);

  const claims = decodeJwtPayload(token);
  expect(claims.sub).toMatch(UUID);
  expect(claims.name).toBe("陳怡君");
  expect(claims.exp - claims.nbf).toBe(4 * 60 * 60);
  expect(claims.video).toMatchObject({
    room: "abc-defg-hij",
    roomJoin: true,
    canPublish: true,
    canPublishData: true,
    canSubscribe: true,
    canUpdateOwnMetadata: true,
  });
  expect(claims.roomConfig).toMatchObject({
    maxParticipants: 8,
    emptyTimeout: 60,
    departureTimeout: 30,
    agents: [{ agentName: "gemini-translator" }],
  });

  // 每次拿到的 identity 都不一樣。
  const again = await request.post("/api/token", { data: { room: "abc-defg-hij", name: "陳怡君" } });
  expect(decodeJwtPayload((await again.json()).token).sub).not.toBe(claims.sub);
});

test("token API：代碼格式不對、沒有名字、用 GET 都不給 token", async ({ request }) => {
  for (const data of [
    { room: "ABC-DEFG-HIJ", name: "A" },
    { room: "../admin", name: "A" },
    { room: "abc-defg-hij", name: "   " },
    { room: "abc-defg-hij", name: "x".repeat(41) },
    { room: "abc-defg-hij" },
  ]) {
    const response = await request.post("/api/token", { data });
    expect(response.status(), JSON.stringify(data)).toBe(400);
  }
  expect((await request.post("/api/token", { data: "not json" })).status()).toBe(400);
  expect((await request.get("/api/token?room=abc-defg-hij&name=A")).status()).toBe(405);
});

test("加入失敗時，會前預覽顯示中文原因、可以再按一次", async ({ page }) => {
  await page.goto("/abc-defg-hij");
  await page.getByLabel("你的名字").fill("測試");
  const joinButton = page.getByRole("button", { name: "立即加入" });

  await page.route("**/api/token", (route) => route.fulfill({ status: 500, body: "{}" }));
  await joinButton.click();
  await expect(page.getByRole("alert").filter({ hasText: "目前無法加入會議" })).toBeVisible();
  await expect(joinButton).toBeEnabled();

  await page.unroute("**/api/token");
  await page.route("**/api/token", (route) => route.abort("internetdisconnected"));
  await joinButton.click();
  await expect(page.getByRole("alert").filter({ hasText: "無法連線到會議，請檢查網路後再試一次。" })).toBeVisible();
  await expect(joinButton).toBeEnabled();
});

test("token API：請求內容太大回 413（階段 5）", async ({ request }) => {
  const response = await request.post("/api/token", {
    data: { room: "abc-defg-hij", name: "A", padding: "x".repeat(4096) },
  });
  expect(response.status()).toBe(413);
});

test("每場最多 8 人：第 9 個人拿不到 token，會前預覽顯示「這場會議已滿」；有人離開後就能加入", async ({
  browser,
  request,
}) => {
  test.setTimeout(300_000);
  const code = randomMeetingCode();
  const contexts: BrowserContext[] = [];
  try {
    for (let i = 1; i <= 8; i++) {
      const context = await browser.newContext();
      contexts.push(context);
      const page = await context.newPage();
      await page.goto(`/${code}`);
      await turnOffPreJoinMic(page);
      await turnOffPreJoinCamera(page);
      await joinFromPreJoin(page, `參加者${i}`);
    }
    await expect
      .poll(async () => (await listParticipants(code)).filter((p) => !p.isAgent).length, { timeout: 30_000 })
      .toBe(8);

    const refused = await request.post("/api/token", { data: { room: code, name: "第九位" } });
    expect(refused.status()).toBe(409);
    expect(refused.headers()["cache-control"]).toContain("no-store");

    const ninthContext = await browser.newContext();
    contexts.push(ninthContext);
    const ninth = await ninthContext.newPage();
    await ninth.goto(`/${code}`);
    await turnOffPreJoinMic(ninth);
    await ninth.getByLabel("你的名字").fill("第九位");
    await ninth.getByRole("button", { name: "立即加入" }).click();
    await expect(ninth.getByRole("alert").filter({ hasText: "這場會議已滿（最多 8 人）" })).toBeVisible();

    // 一個人離開：第九位就能加入（翻譯 Agent 不佔名額）。
    await contexts[0].close();
    await expect
      .poll(async () => (await listParticipants(code)).filter((p) => !p.isAgent).length, { timeout: 30_000 })
      .toBe(7);
    await ninth.getByRole("button", { name: "立即加入" }).click();
    await expect(ninth.locator("footer").getByRole("button", { name: "退出通話" })).toBeVisible();
  } finally {
    for (const context of contexts) await context.close().catch(() => {});
  }
});

test("叫回翻譯 Agent 的 API（POST /api/translator）只給會議中的人", async ({ page, request }) => {
  test.setTimeout(120_000);
  const code = randomMeetingCode();
  const post = (headers: Record<string, string>, data: unknown = { room: code }) =>
    request.post("/api/translator", { headers, data });

  expect((await post({})).status()).toBe(401);
  expect((await post({ Authorization: "Bearer not-a-real-token" })).status()).toBe(401);
  expect((await post({ Authorization: "Bearer x" }, { room: "BAD-CODE" })).status()).toBe(400);
  expect((await post({ Authorization: "Bearer x" }, { room: code, padding: "x".repeat(4096) })).status()).toBe(413);
  expect((await request.get("/api/translator")).status()).toBe(405);

  // 別場會議的 token：403。
  const otherRoom = await (await request.post("/api/token", { data: { room: randomMeetingCode(), name: "X" } })).json();
  expect((await post({ Authorization: `Bearer ${otherRoom.token}` })).status()).toBe(403);

  // 這場會議還沒有人：404。
  const early = await (await request.post("/api/token", { data: { room: code, name: "Y" } })).json();
  expect((await post({ Authorization: `Bearer ${early.token}` })).status()).toBe(404);

  // 有人在會議裡：本人才可以；Agent 已經在房間時不再派送。
  const tokenResponse = page.waitForResponse("**/api/token");
  await page.goto(`/${code}`);
  await turnOffPreJoinMic(page);
  await joinFromPreJoin(page, "會議中的人");
  const { token } = await (await tokenResponse).json();
  expect((await post({ Authorization: `Bearer ${early.token}` })).status()).toBe(403); // 拿了 token 但沒進房
  await expect
    .poll(async () => {
      const response = await post({ Authorization: `Bearer ${token}` });
      return `${response.status()} ${(await response.json()).status ?? ""}`;
    }, { timeout: 30_000 })
    .toBe("200 present");
});
