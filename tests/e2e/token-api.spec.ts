import { expect, test } from "@playwright/test";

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
