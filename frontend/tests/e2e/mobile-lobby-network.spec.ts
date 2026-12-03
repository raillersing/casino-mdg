import { expect, test } from "@playwright/test";

test("lobby tables poll after fifteen seconds and refresh on foreground", async ({
  page,
}) => {
  await page.clock.install();
  let tableRequests = 0;
  await page.route("**/api/v1/games/tables/**", (route) => {
    if (route.request().method() !== "GET") return route.continue();
    tableRequests += 1;
    return route.fulfill({ json: { results: [] } });
  });
  await page.route("**/api/v1/games/live-stats/", (route) =>
    route.fulfill({ json: { running_tables_verified: true, games: {} } }),
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/lobby/ludo");
  await expect(
    page.getByRole("heading", { name: "Tables disponibles" }),
  ).toBeVisible();
  await expect.poll(() => tableRequests).toBe(1);

  await page.clock.fastForward(5000);
  await expect.poll(() => tableRequests).toBe(1);
  await page.clock.fastForward(10000);
  await expect.poll(() => tableRequests).toBe(2);
  // The in-flight guard intentionally ignores foreground events until the
  // previous response settles; allow its async resolution before triggering.
  await page.waitForTimeout(250);

  await page.evaluate(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(() => tableRequests).toBe(3);
});

test("lobby initial data refresh does not duplicate its live-stat request", async ({
  page,
}) => {
  await page.clock.install();
  let liveStatsRequests = 0;
  await page.route("**/api/v1/games/tables/**", (route) =>
    route.fulfill({ json: { results: [] } }),
  );
  await page.route("**/api/v1/games/live-stats/", (route) => {
    liveStatsRequests += 1;
    return route.fulfill({
      json: { running_tables_verified: true, games: {} },
    });
  });
  await page.goto("/lobby/ludo");
  await expect(
    page.getByRole("heading", { name: "Tables disponibles" }),
  ).toBeVisible();
  await expect.poll(() => liveStatsRequests).toBe(1);

  await page.clock.fastForward(15000);
  await expect.poll(() => liveStatsRequests).toBe(1);
  await page.clock.fastForward(15000);
  await expect.poll(() => liveStatsRequests).toBe(2);
});

test("a slow previous game cannot replace the current lobby", async ({ page }) => {
  let releaseOld!: () => void;
  const oldResponse = new Promise<void>((resolve) => {
    releaseOld = resolve;
  });
  let oldStarted = false;
  let finishOld!: () => void;
  const oldFinished = new Promise<void>((resolve) => {
    finishOld = resolve;
  });
  const table = (game: string) => ({
    id: game,
    table_code: game,
    name: game === "ludo" ? "Ancienne table Ludo" : "Nouvelle table Domino",
    game_type: game,
    stakes: "Gratuit",
    stake_amount: 0,
    max_players: 4,
    player_count: 1,
    mode: "HUMAN_MATCH",
    status: "open",
    is_private: false,
    joined: false,
    club_id: null,
    club_name: null,
  });
  await page.route("**/api/v1/games/tables/**", async (route) => {
    const game = new URL(route.request().url()).searchParams.get("game_type");
    if (game === "ludo") {
      oldStarted = true;
      await oldResponse;
      try {
        await route.fulfill({ json: { results: [table("ludo")] } });
      } catch {
        // Changing the game cancels the request in the browser.
      } finally {
        finishOld();
      }
      return;
    }
    await route.fulfill({ json: { results: [table("domino")] } });
  });
  try {
    await page.goto("/lobby?filter=ludo");
    await expect.poll(() => oldStarted).toBe(true);
    await page.getByRole("button", { name: /Domino Double-Six/ }).click();
    await expect(page.getByText("Nouvelle table Domino", { exact: true })).toBeVisible();
    releaseOld();
    await oldFinished;
    await expect(page.getByText("Ancienne table Ludo", { exact: true })).toHaveCount(0);
    await expect(page.getByText("Nouvelle table Domino", { exact: true })).toBeVisible();
  } finally {
    releaseOld();
  }
});
