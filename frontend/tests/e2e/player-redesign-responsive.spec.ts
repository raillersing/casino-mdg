import { expect, test, type Page } from "@playwright/test";

const SAMPLE_TABLES = [
  {
    id: "tbl-belote-v4-1",
    name: "Belote Royale Tana",
    game_type: "belote",
    status: "open",
    mode: "HUMAN_MATCH",
    stakes: "Gratuit",
    player_count: 2,
    max_players: 4,
    stake_amount: 0,
    is_private: false,
    club_id: null,
    club_name: null,
    table_code: "BELV41",
    rules_config: {},
  },
  {
    id: "tbl-belote-v4-2",
    name: "Table Amicale Ivato",
    game_type: "belote",
    status: "running",
    mode: "HUMAN_MATCH",
    stakes: "500 Ar",
    player_count: 4,
    max_players: 4,
    stake_amount: 500,
    is_private: false,
    club_id: null,
    club_name: null,
    table_code: "BELV42",
    rules_config: {},
  },
];

async function mockPlayerApis(page: Page) {
  await page.route("**/api/v1/**", async (route) => {
    const url = route.request().url();
    if (url.includes("/games/tables/")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ results: SAMPLE_TABLES }),
      });
    }
    if (url.includes("/games/table-capabilities/")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          games: {
            belote: { players: [4], defaults: {} },
            domino: { players: [2, 4], defaults: {} },
            ludo: { players: [2, 4], defaults: {} },
            rami: { players: [2, 4], defaults: {} },
            poker: { players: [2, 6, 9], defaults: {} },
          },
        }),
      });
    }
    if (url.includes("/games/resumable/")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ results: [], sessions: [] }),
      });
    }
    if (url.includes("/games/player-statistics/")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          coverage_started_at: new Date(
            Date.now() - 10 * 86400000,
          ).toISOString(),
          as_of: new Date().toISOString(),
          games: {
            belote: { unique_players_7d: 18, unique_players_30d: 45 },
            domino: { unique_players_7d: 10, unique_players_30d: 22 },
            ludo: { unique_players_7d: 14, unique_players_30d: 31 },
            rami: { unique_players_7d: 8, unique_players_30d: 19 },
            poker: { unique_players_7d: 12, unique_players_30d: 29 },
          },
        }),
      });
    }
    if (url.includes("/games/results/") || url.includes("/games/stats/")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          results: [],
          stats: { played: 12, wins: 8, losses: 4, draws: 0, total_won: 4800 },
        }),
      });
    }
    if (url.includes("/games/leaderboard/")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ results: [] }),
      });
    }
    if (url.includes("/games/tournaments/")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ results: [] }),
      });
    }
    if (url.includes("/games/my-active-sessions/")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ active_sessions: [], tables: [] }),
      });
    }
    if (url.includes("/games/matchmaking/status/")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          human_online: 4,
          estimated_wait_seconds: 15,
          ticket: null,
        }),
      });
    }
    if (url.includes("/games/live-stats/")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          running_tables_verified: true,
          total_online_players: 12,
          total_in_game_players: 4,
          total_running_tables: 1,
          total_open_tables: 2,
          total_active_tables: 3,
          updated_at: new Date().toISOString(),
          games: {
            belote: {
              name: "Belote",
              online_players: 4,
              in_game_players: 2,
              running_tables: 1,
              open_tables: 1,
              total_tables: 2,
            },
            domino: {
              name: "Domino",
              online_players: 2,
              in_game_players: 0,
              running_tables: 0,
              open_tables: 1,
              total_tables: 1,
            },
            ludo: {
              name: "Ludo",
              online_players: 2,
              in_game_players: 0,
              running_tables: 0,
              open_tables: 0,
              total_tables: 0,
            },
            rami: {
              name: "Rami",
              online_players: 2,
              in_game_players: 0,
              running_tables: 0,
              open_tables: 0,
              total_tables: 0,
            },
            poker: {
              name: "Poker",
              online_players: 2,
              in_game_players: 0,
              running_tables: 0,
              open_tables: 0,
              total_tables: 0,
            },
          },
        }),
      });
    }
    if (url.includes("/wallet/balance/")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          account_id: 1,
          currency: "SIM",
          balance: 2500,
          held_balance: 0,
          mga_balance: 15000,
          mga_held_balance: 0,
          accounts: [
            { currency: "SIM", balance: 2500, held_balance: 0 },
            { currency: "MGA", balance: 15000, held_balance: 0 },
          ],
        }),
      });
    }
    if (url.includes("/wallet/transactions/")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ results: [], count: 0 }),
      });
    }
    if (url.includes("/payments/capabilities/")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          mode: "sandbox",
          sandbox_enabled: true,
          live_payments_enabled: false,
          providers: {
            mvola: { deposit: false, withdrawal: false, sandbox: true },
            orange_money: { deposit: false, withdrawal: false, sandbox: true },
            airtel_money: { deposit: false, withdrawal: false, sandbox: true },
          },
        }),
      });
    }
    if (url.includes("/auth/me/")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: "usr-v4-1",
          display_name: "Nomena",
          phone: "+261340000001",
          email: "nomena@example.com",
          email_verified: true,
          xp: 340,
          level: 4,
          is_staff: false,
        }),
      });
    }
    if (url.includes("/games/stats/")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          stats: { played: 12, wins: 8, losses: 4, draws: 0, total_won: 4800 },
        }),
      });
    }
    if (url.includes("/kyc/status/")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          level: "standard",
          limits_mga: { deposit: 100000, withdrawal: 100000 },
          request: null,
        }),
      });
    }
    if (url.includes("/responsible-gaming/")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ is_blocked: false, daily_deposit_limit: null }),
      });
    }
    if (url.includes("/missions/")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ missions: [] }),
      });
    }
    if (url.includes("/notifications/preferences/")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          game_invites: true,
          matchmaking: true,
          table_turns: true,
          product_updates: false,
        }),
      });
    }
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ results: [] }),
    });
  });
}

async function seedAuthUser(page: Page) {
  await page.addInitScript(() => {
    window.localStorage.setItem("mdg_access_token", "fake-v4-token");
    window.localStorage.setItem("mdg_refresh_token", "fake-v4-refresh");
  });
}

const VIEWPORTS = [
  { name: "mobile-compact", width: 360, height: 800, expectSidebar: false },
  { name: "mobile-landscape", width: 667, height: 375, expectSidebar: false },
  { name: "tablet-portrait", width: 768, height: 1024, expectSidebar: false },
  { name: "tablet-landscape", width: 1024, height: 768, expectSidebar: true },
  { name: "desktop", width: 1440, height: 900, expectSidebar: true },
];

for (const vp of VIEWPORTS) {
  test(`multi-device layout & zero overflow on ${vp.name} (${vp.width}x${vp.height})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await seedAuthUser(page);
    await mockPlayerApis(page);

    for (const route of [
      "/",
      "/games",
      "/lobby/belote",
      "/mes-parties",
      "/wallet",
      "/profile",
    ]) {
      await page.goto(route, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(180);

      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      expect(
        overflow.scrollWidth,
        `${vp.name} overflow on ${route}: scrollWidth=${overflow.scrollWidth} > clientWidth=${overflow.clientWidth}`,
      ).toBeLessThanOrEqual(overflow.clientWidth + 1);

      if (vp.expectSidebar) {
        await expect(page.locator(".sidebar")).toBeVisible();
        const sidebarBox = await page.locator(".sidebar").boundingBox();
        const mainBox = await page.locator(".main-shell").boundingBox();
        expect(sidebarBox).not.toBeNull();
        expect(mainBox).not.toBeNull();
        expect(mainBox!.x).toBeGreaterThanOrEqual(sidebarBox!.width - 1);
      } else {
        await expect(page.locator(".bottom-nav")).toBeVisible();
        await expect(page.locator(".bottom-nav > a")).toHaveCount(5);
      }
    }
  });
}

test("home exposes all 5 games in 1 tap, lobby shows seat meters, profile omits stray Rakoto suffix", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedAuthUser(page);
  await mockPlayerApis(page);

  await page.goto("/", { waitUntil: "domcontentloaded" });
  // UI/UX Pro Max: Skip link exists & mobile topbar is decluttered (< 640px)
  await expect(page.locator("a.skip-link")).toHaveAttribute(
    "href",
    "#main-content",
  );
  await expect(page.locator(".topbar-telemetry")).toBeHidden();
  await expect(page.locator(".topbar-action-social")).toBeHidden();
  await expect(page.locator(".topbar-action-missions")).toBeHidden();

  // UI/UX Pro Max: Games appear FIRST above the mode intent cards
  const featured = page.locator(".home-game-featured-card");
  await expect(featured).toHaveCount(5);
  await expect(featured.first()).toHaveAttribute(
    "href",
    "/lobby/belote?action=matchmaking",
  );
  const featuredBox = await page.locator(".home-game-featured").boundingBox();
  const intentsBox = await page.locator(".home-game-intents").boundingBox();
  expect(featuredBox).not.toBeNull();
  expect(intentsBox).not.toBeNull();
  expect(featuredBox!.y).toBeLessThan(intentsBox!.y);

  const primaryCtaBox = await page.locator(".home-game-primary").boundingBox();
  expect(primaryCtaBox?.height ?? 0).toBeGreaterThanOrEqual(44);

  await page.goto("/games", { waitUntil: "domcontentloaded" });
  await expect(page.locator(".discovery-art-badge")).toHaveCount(5);

  await page.goto("/lobby/belote", { waitUntil: "domcontentloaded" });
  await expect(page.locator(".table-seat-meter")).toHaveCount(2);

  await page.goto("/profile", { waitUntil: "domcontentloaded" });
  await expect(page.locator(".profile-head h1")).toHaveText("Nomena");
  await expect(page.locator(".profile-head h1")).not.toContainText("Rakoto");
  await expect(page.locator(".notification-settings")).toContainText(
    "Invitations de table",
  );
  await expect(page.locator(".notification-settings")).not.toContainText(
    "profile.notification",
  );
});
