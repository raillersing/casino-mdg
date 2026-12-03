import { expect, test } from "@playwright/test";

test("rapid taps submit only one matchmaking queue request", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("mdg_access_token", "queue-dedupe-token");
    localStorage.setItem("mdg_refresh_token", "queue-dedupe-refresh");
  });
  await page.route("**/api/v1/auth/me/", (route) =>
    route.fulfill({
      json: {
        id: "player-queue",
        display_name: "Miora",
        phone: "340000000",
        level: 1,
        xp: 0,
        is_staff: false,
      },
    }),
  );
  await page.route("**/api/v1/wallet/balance/", (route) =>
    route.fulfill({ json: { balance: 0, held_balance: 0, mga_balance: 0, mga_held_balance: 0 } }),
  );
  await page.route("**/api/v1/games/tables/**", (route) =>
    route.fulfill({ json: { results: [] } }),
  );
  await page.route("**/api/v1/games/table-capabilities/", (route) =>
    route.fulfill({ json: { games: { ludo: { players: [2, 4], defaults: {} } } } }),
  );
  await page.route("**/api/v1/games/matchmaking/status/**", (route) =>
    route.fulfill({ json: { human_online: 0, estimated_wait_seconds: null, ticket: null } }),
  );
  await page.route("**/api/v1/games/matchmaking/heartbeat/", (route) =>
    route.fulfill({ json: { status: "online", game_type: "ludo" } }),
  );

  let calls = 0;
  let release: (() => void) | undefined;
  await page.route("**/api/v1/games/matchmaking/queue/", async (route) => {
    calls += 1;
    await new Promise<void>((resolve) => {
      release = resolve;
    });
    await route.fulfill({
      json: {
        ticket: {
          id: "ludo-pending",
          ticket_id: "ludo-pending",
          game_type: "ludo",
          status: "queued",
          target_players: 2,
          created_at: new Date().toISOString(),
        },
        created: true,
      },
    });
  });

  await page.goto("/lobby/ludo");
  const search = page.locator(".game-lobby-find");
  await expect(search).toHaveAccessibleName(/Trouver des joueurs pour Ludo/i);
  await search.click();
  await expect(search).toBeDisabled();
  await expect(search.getByText("Lancement de la recherche…")).toBeVisible();
  expect(calls).toBe(1);
  release?.();
  await expect(page.locator(".game-lobby-searching")).toBeVisible();
  expect(calls).toBe(1);
});

test("cancellation wins over an older status response; a matched cancellation stays resumable", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("mdg_access_token", "race-token");
    localStorage.setItem("mdg_refresh_token", "race-refresh");
  });
  await page.route("**/api/v1/auth/me/", (route) =>
    route.fulfill({ json: { id: "race-user", display_name: "Miora", phone: "340000000", xp: 0, level: 1, is_staff: false } }),
  );
  await page.route("**/api/v1/wallet/balance/", (route) =>
    route.fulfill({ json: { balance: 0, held_balance: 0, mga_balance: 0, mga_held_balance: 0 } }),
  );
  await page.route("**/api/v1/games/tables/**", (route) =>
    route.fulfill({ json: { results: [] } }),
  );
  await page.route("**/api/v1/games/table-capabilities/", (route) =>
    route.fulfill({ json: { games: { ludo: { players: [2], defaults: {} } } } }),
  );
  await page.route("**/api/v1/games/matchmaking/heartbeat/", (route) =>
    route.fulfill({ json: { status: "searching", game_type: "ludo" } }),
  );
  const ticket = {
    ticket_id: "race-ticket", game_type: "ludo", status: "queued",
    target_players: 2, created_at: new Date().toISOString(),
    waiting_seconds: 0, timeout_seconds: null, table_id: null, table_code: null,
  };
  const matched = { ...ticket, status: "matched", table_id: "race-table", table_code: "RACE-TABLE" };
  let queued = false;
  let cancelled = false;
  let held = false;
  let release!: () => void;
  let finished!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const complete = new Promise<void>((resolve) => { finished = resolve; });
  await page.route("**/api/v1/games/matchmaking/status/**", async (route) => {
    if (queued && !cancelled && !held) {
      held = true;
      await gate;
      try {
        await route.fulfill({ json: { human_online: 1, estimated_wait_seconds: null, ticket } });
      } finally {
        finished();
      }
      return;
    }
    await route.fulfill({ json: { human_online: 1, estimated_wait_seconds: null, ticket: cancelled ? matched : null } });
  });
  await page.route("**/api/v1/games/matchmaking/queue/", (route) => {
    queued = true;
    return route.fulfill({ json: { ticket, created: true } });
  });
  await page.route("**/api/v1/games/matchmaking/queue/race-ticket/", (route) => {
    expect(route.request().method()).toBe("DELETE");
    cancelled = true;
    return route.fulfill({ json: { ticket: matched } });
  });
  try {
    await page.goto("/lobby/ludo");
    await page.locator(".game-lobby-find").click();
    await expect(page.locator(".game-lobby-searching")).toBeVisible();
    await expect.poll(() => held).toBe(true);
    await page.locator(".game-lobby-cancel").click();
    await expect(page.getByText(/La partie a été trouvée avant l'annulation/)).toBeVisible();
    release();
    await complete;
    await expect(page.locator(".game-lobby-searching")).toHaveCount(0);
    await expect(page.locator('a[href*="RACE-TABLE"]')).toBeVisible();
    await expect(page).toHaveURL(/\/lobby\/ludo$/);
  } finally {
    release();
  }
});
