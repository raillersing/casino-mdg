import { expect, test, type Page } from "@playwright/test";

function makeFutureJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(
    JSON.stringify({ alg: "HS256", typ: "JWT" }),
  ).toString("base64url");
  const body = Buffer.from(
    JSON.stringify({
      exp: Math.floor(Date.now() / 1000) + 300,
      iat: Math.floor(Date.now() / 1000),
      ...payload,
    }),
  ).toString("base64url");
  return `${header}.${body}.sig`;
}

async function installMockWebSocket(page: Page) {
  await page.addInitScript(() => {
    const NativeWebSocket = window.WebSocket;
    const win = window as unknown as {
      __wsInstances: Array<{
        url: string;
        readyState: number;
        closed: boolean;
        sent: string[];
        onmessage: ((event: MessageEvent<string>) => void) | null;
        onopen: (() => void) | null;
        onclose: (() => void) | null;
        close: () => void;
      }>;
      __wsOpenCount: number;
      __wsCloseCount: number;
    };
    win.__wsInstances = [];
    win.__wsOpenCount = 0;
    win.__wsCloseCount = 0;

    class MockWebSocket {
      static CONNECTING = 0;
      static OPEN = 1;
      static CLOSING = 2;
      static CLOSED = 3;
      url: string;
      readyState = 0;
      closed = false;
      sent: string[] = [];
      onopen: (() => void) | null = null;
      onclose: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onmessage: ((event: MessageEvent<string>) => void) | null = null;

      constructor(url: string | URL, protocols?: string | string[]) {
        const strUrl = String(url);
        if (!strUrl.includes("/ws")) {
          return new NativeWebSocket(
            strUrl,
            protocols,
          ) as unknown as MockWebSocket;
        }
        this.url = strUrl;
        win.__wsInstances.push(this);
        window.setTimeout(() => {
          if (this.closed) return;
          this.readyState = 1;
          win.__wsOpenCount++;
          this.onopen?.();
        }, 20);
      }

      send(data: string) {
        this.sent.push(String(data));
      }

      close() {
        if (this.closed) return;
        this.closed = true;
        this.readyState = 3;
        win.__wsCloseCount++;
        this.onclose?.();
      }
    }

    (window as unknown as { WebSocket: typeof MockWebSocket }).WebSocket =
      MockWebSocket;
  });
}

async function stubSignedInUser(page: Page, userId = "user-mobile-1") {
  const token = makeFutureJwt({ sub: userId });
  await page.addInitScript(
    ({ accessToken }) => {
      localStorage.setItem("mdg_access_token", accessToken);
      localStorage.setItem("mdg_refresh_token", "refresh-token");
    },
    { accessToken: token },
  );
  await page.route("**/api/v1/auth/me/", (route) =>
    route.fulfill({
      json: {
        id: userId,
        display_name: "Miora",
        phone: "340000000",
        xp: 120,
        level: 2,
        is_staff: false,
      },
    }),
  );
  await page.route("**/api/v1/wallet/balance/", (route) =>
    route.fulfill({
      json: {
        account_id: 1,
        balance: 10000,
        held_balance: 0,
        currency: "SIM",
        mga_balance: 25000,
        mga_held_balance: 0,
      },
    }),
  );
  await page.route("**/api/v1/games/matchmaking/heartbeat/", (route) =>
    route.fulfill({ json: { ok: true } }),
  );
  await page.route("**/api/v1/analytics/events/", (route) =>
    route.fulfill({ status: 204, body: "" }),
  );
  await page.route("**/api/v1/games/tables/*/chat/**", (route) =>
    route.fulfill({ json: { results: [] } }),
  );
  await page.route("**/api/v1/social/tables/*/chat/**", (route) =>
    route.fulfill({ json: { results: [] } }),
  );
  await page.route("**/api/v1/ping/**", (route) =>
    route.fulfill({ json: { status: "ok" } }),
  );
}

for (const width of [320, 360, 390, 430]) {
  test(`Lot 1: mobile Ludo Roll Dice uses real click without bottom-nav interception or raw keys at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 740 });
    await installMockWebSocket(page);
    await stubSignedInUser(page, "p1");

    const tableId = "ludo-table-1";
    const admission = makeFutureJwt({
      sub: "p1",
      table_id: tableId,
      game_type: "ludo",
      role: "player",
    });
    await page.route("**/api/v1/games/tables/**", (route) =>
      route.fulfill({
        json: {
          results: [
            {
              id: tableId,
              table_code: "LUDO-01",
              name: "Ludo Mobile",
              game_type: "ludo",
              stakes: "Gratuit",
              stake_amount: 0,
              max_players: 2,
              player_count: 2,
              status: "running",
              is_private: false,
              joined: true,
            },
          ],
        },
      }),
    );

    await page.goto(
      `/game/ludo/LUDO-01?table_id=${tableId}&admission_token=${admission}`,
    );

    // Bottom nav must not render on game pages
    await expect(page.locator(".bottom-nav")).toHaveCount(0);

    // Wait for active game socket open (StrictMode in dev may mount once then remount once)
    await expect
      .poll(() =>
        page.evaluate(
          () => (window as unknown as { __wsOpenCount: number }).__wsOpenCount,
        ),
      )
      .toBeGreaterThanOrEqual(1);
    await expect
      .poll(() =>
        page.evaluate(() => {
          const sock = (
            window as unknown as {
              __wsInstances: Array<{ readyState: number }>;
            }
          ).__wsInstances.at(-1);
          return sock?.readyState;
        }),
      )
      .toBe(1);

    await page.evaluate(
      ({ tid }) => {
        const sock = (
          window as unknown as {
            __wsInstances: Array<{
              onmessage: ((e: MessageEvent<string>) => void) | null;
            }>;
          }
        ).__wsInstances.at(-1);
        sock?.onmessage?.(
          new MessageEvent("message", {
            data: JSON.stringify({
              type: "state",
              sequence: 3,
              payload: {
                table_id: tid,
                game_type: "ludo",
                players: {
                  p1: { id: "p1", name: "Miora", seat: 0, is_active: true },
                  p2: { id: "p2", name: "Faly", seat: 1, is_active: true },
                },
                game_state: {
                  players: [
                    {
                      id: "p1",
                      color: 0,
                      score: 0,
                      pawns: [
                        { id: 0, state: "base", position: -1 },
                        { id: 1, state: "base", position: -1 },
                        { id: 2, state: "base", position: -1 },
                        { id: 3, state: "base", position: -1 },
                      ],
                    },
                    {
                      id: "p2",
                      color: 1,
                      score: 0,
                      pawns: [
                        { id: 0, state: "base", position: -1 },
                        { id: 1, state: "base", position: -1 },
                        { id: 2, state: "base", position: -1 },
                        { id: 3, state: "base", position: -1 },
                      ],
                    },
                  ],
                  current: 0,
                  current_player_id: "p1",
                  can_roll: true,
                  can_move: false,
                  valid_moves: [],
                  last_roll: 0,
                  finished: false,
                },
              },
            }),
          }),
        );
      },
      { tid: tableId },
    );

    const bodyText = await page.locator("body").innerText();
    expect(bodyText).not.toContain("game.rollDice");
    expect(bodyText).not.toContain("game.choosePawn");
    expect(bodyText).not.toContain("game.waitingOpponent");

    // Must be a single unmistakable primary Roll Dice button in .game-controls, clickable with real click!
    const rollBtn = page
      .locator(".game-controls")
      .getByRole("button", { name: /Lancer le dé/i });
    await expect(rollBtn).toHaveCount(1);
    await expect(rollBtn).toBeVisible();
    await rollBtn.click();

    await expect
      .poll(() =>
        page.evaluate(() => {
          const sock = (
            window as unknown as { __wsInstances: Array<{ sent: string[] }> }
          ).__wsInstances.at(-1);
          return (sock?.sent || []).some((m) => m.includes('"roll_dice"'));
        }),
      )
      .toBe(true);
  });
}

test("Lot 1 & Lot 2: Domino keeps a single stable WebSocket (no flapping), shows Connecté, and exposes clean playable controls", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await installMockWebSocket(page);
  await stubSignedInUser(page, "p1");

  const tableId = "domino-table-1";
  const admission = makeFutureJwt({
    sub: "p1",
    table_id: tableId,
    game_type: "domino",
    role: "player",
  });

  let joinApiCalls = 0;
  await page.route("**/api/v1/games/tables/**", (route) => {
    if (route.request().url().includes("/join/")) {
      joinApiCalls++;
      return route.fulfill({
        json: {
          admission_token: makeFutureJwt({ sub: "p1", table_id: tableId }),
          table: {
            id: tableId,
            table_code: "DOM-01",
            name: "Domino Test",
            game_type: "domino",
            max_players: 2,
            player_count: 2,
            status: "running",
            is_private: false,
            joined: true,
          },
        },
      });
    }
    return route.fulfill({
      json: {
        results: [
          {
            id: tableId,
            table_code: "DOM-01",
            name: "Domino Test",
            game_type: "domino",
            stakes: "Gratuit",
            stake_amount: 0,
            max_players: 2,
            player_count: 2,
            status: "running",
            is_private: false,
            joined: true,
          },
        ],
      },
    });
  });

  await page.goto(
    `/game/domino/DOM-01?table_id=${tableId}&admission_token=${admission}`,
  );

  await expect
    .poll(() =>
      page.evaluate(() => {
        const sock = (
          window as unknown as { __wsInstances: Array<{ readyState: number }> }
        ).__wsInstances.at(-1);
        return sock?.readyState;
      }),
    )
    .toBe(1);

  // Give effects time to settle and assert NO socket flapping or duplicate joins
  const beforeSettle = await page.evaluate(() => {
    const win = window as unknown as {
      __wsOpenCount: number;
      __wsCloseCount: number;
    };
    return { opens: win.__wsOpenCount, closes: win.__wsCloseCount };
  });
  await page.waitForTimeout(800);
  const afterSettle = await page.evaluate(() => {
    const win = window as unknown as {
      __wsOpenCount: number;
      __wsCloseCount: number;
    };
    return { opens: win.__wsOpenCount, closes: win.__wsCloseCount };
  });
  // Zero flapping after initial mount (at most 1 StrictMode remount in dev, 0 afterwards)
  expect(afterSettle.opens).toBe(beforeSettle.opens);
  expect(afterSettle.closes).toBe(beforeSettle.closes);
  expect(afterSettle.opens).toBeLessThanOrEqual(2);
  expect(joinApiCalls).toBe(0);

  // Inject Domino board state with 1 playable tile matching both ends (2 and 5) and 1 unplayable tile (0|0)
  await page.evaluate(
    ({ tid }) => {
      const sock = (
        window as unknown as {
          __wsInstances: Array<{
            onmessage: ((e: MessageEvent<string>) => void) | null;
          }>;
        }
      ).__wsInstances.at(-1);
      sock?.onmessage?.(
        new MessageEvent("message", {
          data: JSON.stringify({
            type: "state",
            sequence: 5,
            payload: {
              table_id: tid,
              game_type: "domino",
              players: {
                p1: { id: "p1", name: "Miora", seat: 0, is_active: true },
                p2: { id: "p2", name: "Faly", seat: 1, is_active: true },
              },
              game_state: {
                players: [
                  {
                    id: "p1",
                    seat: 0,
                    tile_count: 2,
                    score: 0,
                    hand: [
                      { left: 2, right: 5 },
                      { left: 0, right: 0 },
                    ],
                  },
                  { id: "p2", seat: 1, tile_count: 6, score: 0, hand: null },
                ],
                board: [{ left: 2, right: 5 }],
                left_end: 2,
                right_end: 5,
                boneyard_count: 10,
                current: 0,
                current_player_id: "p1",
                finished: false,
                blocked: false,
              },
            },
          }),
        }),
      );
    },
    { tid: tableId },
  );

  // Header shows Connecté (never stuck on Connexion…)
  await expect(page.locator(".game-room-head")).toContainText("Connecté");
  await expect(page.locator(".game-room-head")).not.toContainText("Connexion…");

  // Only playable tile [2|5] gets left/right buttons in .game-controls (no unplayable [0|0] clutter)
  await expect(
    page.locator(".game-controls").getByRole("button", { name: "◀ [2|5]" }),
  ).toBeVisible();
  await expect(
    page.locator(".game-controls").getByRole("button", { name: "[2|5] ▶" }),
  ).toBeVisible();
  await expect(page.locator(".game-controls")).not.toContainText("[0 | 0]");

  await page
    .locator(".game-controls")
    .getByRole("button", { name: "[2|5] ▶" })
    .click();
  await expect
    .poll(() =>
      page.evaluate(() => {
        const sock = (
          window as unknown as { __wsInstances: Array<{ sent: string[] }> }
        ).__wsInstances.at(-1);
        return (sock?.sent || []).some(
          (m) => m.includes('"play_tile"') && m.includes('"right"'),
        );
      }),
    )
    .toBe(true);
});

test("Lot 3: Wallet distinguishes visitor, loading, error+retry, confirmed zero, and confirmed positive balances", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });

  // 1. Visitor (unauthenticated) — never shows 0 Ar or Disponible immédiatement
  await page.goto("/wallet");
  await expect(
    page.getByText(/Connexion requise pour consulter vos soldes/i),
  ).toBeVisible();
  await expect(page.getByTestId("wallet-mga-card")).not.toContainText("0 Ar");
  await expect(page.getByTestId("wallet-mga-card")).not.toContainText(
    "Disponible immédiatement",
  );
  await expect(
    page.getByRole("button", { name: /Historique/i }),
  ).not.toContainText("(0)");

  // 2. Signed-in with API error -> shows unavailable + Réessayer (never 0 Ar), then recovers to confirmed 0 Ar
  await stubSignedInUser(page, "wallet-u1");
  let failWallet = true;
  let mgaValue = 0;
  await page.route("**/api/v1/wallet/balance/", (route) => {
    if (failWallet) {
      return route.fulfill({
        status: 503,
        json: { detail: "Service portefeuille indisponible." },
      });
    }
    return route.fulfill({
      json: {
        account_id: 1,
        balance: 0,
        held_balance: 0,
        currency: "SIM",
        mga_balance: mgaValue,
        mga_held_balance: 0,
      },
    });
  });
  await page.route("**/api/v1/wallet/transactions/**", (route) => {
    if (failWallet) {
      return route.fulfill({ status: 503, json: { detail: "Erreur." } });
    }
    return route.fulfill({
      json: { count: 0, next_offset: null, results: [] },
    });
  });
  await page.route("**/api/v1/payments/intents/", (route) => {
    if (failWallet) {
      return route.fulfill({ status: 503, json: { detail: "Erreur." } });
    }
    return route.fulfill({ json: { results: [] } });
  });

  await page.goto("/wallet");
  await expect(page.getByRole("alert")).toContainText(/indisponibles/i);
  await expect(page.getByTestId("wallet-mga-card")).toContainText(
    "Solde indisponible",
  );
  await expect(page.getByTestId("wallet-mga-card")).not.toContainText("0 Ar");

  // 3. Recovery to confirmed 0 Ar
  failWallet = false;
  mgaValue = 0;
  await page.getByRole("button", { name: /Réessayer/i }).click();
  await expect(page.getByTestId("wallet-mga-card")).toContainText("0 Ar");
  await expect(page.getByTestId("wallet-mga-card")).toContainText(
    "Solde confirmé à 0 Ar",
  );
  await expect(page.getByTestId("wallet-mga-card")).not.toContainText(
    "Disponible immédiatement",
  );

  // 4. Confirmed non-zero balance (15 000 Ar)
  mgaValue = 15000;
  await page.reload();
  await expect(page.getByTestId("wallet-mga-card")).toContainText("15");
  await expect(page.getByTestId("wallet-mga-card")).toContainText(
    "Solde disponible",
  );
  await expect(
    page.getByRole("button", { name: /Retirer mes gains/i }),
  ).toBeEnabled();
});

test("Lot 3: Lobby never displays 0 tables alongside a loading error and recovers on retry", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let shouldFail = true;
  await page.route("**/api/v1/games/tables/**", (route) => {
    if (shouldFail) {
      return route.fulfill({
        status: 503,
        json: { detail: "Base de données indisponible" },
      });
    }
    return route.fulfill({
      json: {
        results: [
          {
            id: "t-ok-1",
            table_code: "LUDO-OK",
            name: "Ludo Amis",
            game_type: "ludo",
            stakes: "Gratuit",
            stake_amount: 0,
            max_players: 2,
            player_count: 1,
            status: "open",
            is_private: false,
          },
        ],
      },
    });
  });

  await page.goto("/lobby/ludo");
  await expect(page.getByRole("alert")).toContainText(
    "Impossible de charger les tables.",
  );
  const text = await page.locator("body").innerText();
  expect(text).not.toMatch(/0\s+table/i);

  shouldFail = false;
  await page.getByRole("button", { name: /Réessayer/i }).click();
  await expect(page.getByText("Ludo Amis")).toBeVisible();
  await expect(page.locator(".game-lobby-table-heading")).toContainText(
    "1 table",
  );
});

test("Lot 4: /terms is not 404, auth explains why login is needed and preserves private-code intent", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/v1/games/tables/**", (route) =>
    route.fulfill({ json: { results: [] } }),
  );
  await page.route("**/api/v1/auth/methods/", (route) =>
    route.fulfill({
      json: {
        default_channel: "email",
        email: { available: true },
        sms: { available: false },
      },
    }),
  );

  // Visitor clicks Rejoindre par Code from general lobby
  await page.goto("/lobby");
  await page.getByRole("button", { name: /Rejoindre par Code/i }).click();
  await expect(page).toHaveURL(/\/auth\?next=.*join-private/);
  await expect(
    page.getByText(/rejoindre une table privée par code/i),
  ).toBeVisible();
  await expect(
    page.getByText(/vérification par SMS est actuellement indisponible/i),
  ).toBeVisible();

  // Clicking "conditions du club" opens /terms cleanly (not 404!)
  await page.getByRole("link", { name: /conditions du club/i }).click();
  await expect(page).toHaveURL(/\/terms$/);
  await expect(
    page.getByRole("heading", { name: /Conditions générales/i }),
  ).toBeVisible();
  await expect(page.getByText(/404|introuvable/i)).toHaveCount(0);
});

for (const viewport of [
  { width: 320, height: 740, label: "320px" },
  { width: 360, height: 740, label: "360px" },
  { width: 390, height: 844, label: "390px" },
  { width: 430, height: 932, label: "430px" },
  { width: 667, height: 375, label: "landscape-667x375" },
]) {
  test(`Lot 5: Wallet and Catalog have zero horizontal overflow at ${viewport.label}`, async ({
    page,
  }) => {
    await page.setViewportSize({
      width: viewport.width,
      height: viewport.height,
    });
    await stubSignedInUser(page, "layout-u1");
    await page.route("**/api/v1/wallet/transactions/**", (route) =>
      route.fulfill({ json: { count: 0, next_offset: null, results: [] } }),
    );
    await page.route("**/api/v1/payments/intents/", (route) =>
      route.fulfill({ json: { results: [] } }),
    );

    await page.goto("/wallet");
    await expect(page.getByTestId("wallet-mga-card")).toBeVisible();
    const walletOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(walletOverflow).toBeLessThanOrEqual(0);

    await page.goto("/games");
    await expect(page.locator(".discovery-card")).toHaveCount(5);
    const gamesOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(gamesOverflow).toBeLessThanOrEqual(0);
  });
}

test("Lot 1: Belote, Rami, and Poker mobile controls work with real clicks and no bottom-nav overlap at 360px", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await installMockWebSocket(page);
  await stubSignedInUser(page, "p1");

  const scenarios: Array<{
    game: "belote" | "rami" | "poker";
    tableId: string;
    statePayload: Record<string, unknown>;
    buttonName: RegExp;
    expectedAction: string;
  }> = [
    {
      game: "belote",
      tableId: "belote-mob-1",
      statePayload: {
        players: [
          {
            id: "p1",
            seat: 0,
            team: 0,
            hand: [{ suit: 3, rank: 14 }],
            hand_count: 8,
          },
          { id: "p2", seat: 1, team: 1, hand: null, hand_count: 8 },
          { id: "p3", seat: 2, team: 0, hand: null, hand_count: 8 },
          { id: "p4", seat: 3, team: 1, hand: null, hand_count: 8 },
        ],
        phase: "bidding",
        bidding_round: 1,
        proposed_trump: 3,
        current: 0,
        current_player_id: "p1",
        trick: [],
        team_points: [0, 0],
        cumulative_scores: [0, 0],
      },
      buttonName: /Prendre/i,
      expectedAction: '"take"',
    },
    {
      game: "rami",
      tableId: "rami-mob-1",
      statePayload: {
        players: [
          {
            id: "p1",
            seat: 0,
            score: 0,
            hand_count: 7,
            hand: [
              { suit: 0, rank: 7 },
              { suit: 1, rank: 8 },
            ],
            melds: [],
          },
          { id: "p2", seat: 1, score: 0, hand_count: 7, hand: null, melds: [] },
        ],
        discard: [{ suit: 2, rank: 10 }],
        current: 0,
        current_player_id: "p1",
        finished: false,
      },
      buttonName: /Piocher/i,
      expectedAction: '"draw"',
    },
    {
      game: "poker",
      tableId: "poker-mob-1",
      statePayload: {
        players: [
          {
            id: "p1",
            seat: 0,
            stack: 50000,
            bet: 100,
            total_bet: 100,
            to_call: 0,
            cards: [
              { suit: 3, rank: 14 },
              { suit: 2, rank: 14 },
            ],
            folded: false,
            all_in: false,
          },
          {
            id: "p2",
            seat: 1,
            stack: 50000,
            bet: 100,
            total_bet: 100,
            to_call: 0,
            cards: null,
            folded: false,
            all_in: false,
          },
        ],
        community: [],
        pot: 200,
        current: 0,
        current_player_id: "p1",
        phase: "preflop",
        small_blind: 50,
        big_blind: 100,
        min_raise: 100,
        min_raise_to: 200,
        max_raise_to: 50100,
        to_call: 0,
        allowed_actions: ["fold", "check", "bet", "all_in"],
        winners: [],
      },
      buttonName: /Checker/i,
      expectedAction: '"check"',
    },
  ];

  for (const s of scenarios) {
    const admission = makeFutureJwt({
      sub: "p1",
      table_id: s.tableId,
      game_type: s.game,
      role: "player",
    });
    await page.route("**/api/v1/games/tables/**", (route) =>
      route.fulfill({
        json: {
          results: [
            {
              id: s.tableId,
              table_code: `${s.game.toUpperCase()}-01`,
              name: `${s.game} Mobile`,
              game_type: s.game,
              stakes: "Gratuit",
              stake_amount: 0,
              max_players: s.game === "belote" ? 4 : 2,
              player_count: s.game === "belote" ? 4 : 2,
              status: "running",
              is_private: false,
              joined: true,
            },
          ],
        },
      }),
    );

    await page.goto(
      `/game/${s.game}/${s.game.toUpperCase()}-01?table_id=${s.tableId}&admission_token=${admission}`,
    );
    await expect(page.locator(".bottom-nav")).toHaveCount(0);
    await expect
      .poll(() =>
        page.evaluate(() => {
          const sock = (
            window as unknown as {
              __wsInstances: Array<{ readyState: number }>;
            }
          ).__wsInstances.at(-1);
          return sock?.readyState;
        }),
      )
      .toBe(1);

    await page.evaluate(
      ({ tid, gameType, gameState }) => {
        const sock = (
          window as unknown as {
            __wsInstances: Array<{
              onmessage: ((e: MessageEvent<string>) => void) | null;
            }>;
          }
        ).__wsInstances.at(-1);
        sock?.onmessage?.(
          new MessageEvent("message", {
            data: JSON.stringify({
              type: "state",
              sequence: 4,
              payload: {
                table_id: tid,
                game_type: gameType,
                players: {
                  p1: { id: "p1", name: "Miora", seat: 0, is_active: true },
                  p2: { id: "p2", name: "Faly", seat: 1, is_active: true },
                },
                game_state: gameState,
              },
            }),
          }),
        );
      },
      { tid: s.tableId, gameType: s.game, gameState: s.statePayload },
    );

    const btn = page
      .locator(".game-controls")
      .getByRole("button", { name: s.buttonName })
      .first();
    await expect(btn).toBeVisible();
    await btn.click();

    await expect
      .poll(() =>
        page.evaluate((expected) => {
          const sock = (
            window as unknown as { __wsInstances: Array<{ sent: string[] }> }
          ).__wsInstances.at(-1);
          return (sock?.sent || []).some((m) => m.includes(expected));
        }, s.expectedAction),
      )
      .toBe(true);
  }
});
