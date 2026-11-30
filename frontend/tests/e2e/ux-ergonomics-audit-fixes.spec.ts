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
  await page.route("**/api/v1/payments/capabilities/", (route) =>
    route.fulfill({
      json: {
        mode: "sandbox",
        live_payments_enabled: false,
        sandbox_enabled: true,
        sandbox_webhooks_enabled: false,
        providers: [
          { id: "mvola", label: "MVola (Telma)" },
          { id: "orange", label: "Orange Money" },
          { id: "airtel", label: "Airtel Money" },
        ],
        min_amount: 1000,
        currency: "MGA",
      },
    }),
  );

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
    page.getByRole("button", { name: /Simuler un retrait \(Sandbox\)/i }),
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

  // Clicking "conditions du club" opens /terms cleanly while preserving next (not 404!)
  await page.getByRole("link", { name: /conditions du club/i }).click();
  await expect(page).toHaveURL(/\/terms\?next=.*join-private/);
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

const mobileBoardScenarios: Array<{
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

for (const s of mobileBoardScenarios) {
  test(`Lot 1: ${s.game} mobile controls work with real click and no bottom-nav overlap at 360px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await installMockWebSocket(page);
    await stubSignedInUser(page, "p1");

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
    await expect(btn).toBeEnabled();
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
  });
}

test("Audit P1: Wallet ignores delayed MGA response after switching filter to SIM", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await stubSignedInUser(page, "p1-filter");
  await page.route("**/api/v1/payments/capabilities/", (route) =>
    route.fulfill({
      json: {
        mode: "sandbox",
        live_payments_enabled: false,
        sandbox_enabled: true,
        providers: [],
        min_amount: 1000,
        currency: "MGA",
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
  await page.route("**/api/v1/payments/intents/", (route) =>
    route.fulfill({ json: { results: [] } }),
  );

  let releaseDelayedMga!: () => void;
  const mgaGate = new Promise<void>((resolve) => {
    releaseDelayedMga = resolve;
  });

  await page.route("**/api/v1/wallet/transactions/**", async (route) => {
    const url = new URL(route.request().url());
    const currency = url.searchParams.get("currency");
    if (currency === "MGA") {
      await mgaGate;
      return route.fulfill({
        json: {
          count: 1,
          results: [
            {
              id: "tx-mga-late",
              type: "deposit",
              direction: "credit",
              amount: 25000,
              currency: "MGA",
              status: "completed",
              description: "Dépôt MGA retardé",
              created_at: "2026-11-29T10:00:00Z",
            },
          ],
        },
      });
    }
    if (currency === "SIM") {
      return route.fulfill({
        json: {
          count: 1,
          results: [
            {
              id: "tx-sim-fresh",
              type: "bonus",
              direction: "credit",
              amount: 10000,
              currency: "SIM",
              status: "completed",
              description: "Bonus SIM actuel",
              created_at: "2026-11-29T11:00:00Z",
            },
          ],
        },
      });
    }
    return route.fulfill({ json: { count: 0, results: [] } });
  });

  await page.goto("/wallet");
  await page.getByRole("button", { name: /Historique/i }).click();
  await page.getByRole("button", { name: "Ariary (MGA)" }).click();
  // Switch to SIM before delayed MGA response resolves
  await page.getByRole("button", { name: "Simulation (SIM)" }).click();
  await expect(page.getByText("Bonus SIM actuel")).toBeVisible();

  // Release delayed MGA response and verify SIM stays displayed
  releaseDelayedMga();
  await page.waitForTimeout(300);
  await expect(page.getByText("Bonus SIM actuel")).toBeVisible();
  await expect(page.getByText("Dépôt MGA retardé")).toHaveCount(0);
});

test("Audit P1: Wallet prevents delayed Session A response from overwriting Session B, and marks stale on refresh failure with recovery", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/v1/payments/capabilities/", (route) =>
    route.fulfill({
      json: {
        mode: "sandbox",
        live_payments_enabled: false,
        sandbox_enabled: true,
        providers: [],
        min_amount: 1000,
        currency: "MGA",
      },
    }),
  );

  let releaseSessionA!: () => void;
  const sessionAGate = new Promise<void>((resolve) => {
    releaseSessionA = resolve;
  });
  let markSessionARequested!: () => void;
  const sessionARequested = new Promise<void>((resolve) => {
    markSessionARequested = resolve;
  });
  let failSessionB = false;

  await page.addInitScript(() => {
    localStorage.setItem("mdg_access_token", "token-session-A");
    localStorage.setItem("mdg_refresh_token", "refresh-session-A");
  });
  await page.route("**/api/v1/auth/methods/", (route) =>
    route.fulfill({
      json: {
        default_channel: "email",
        email: { available: true },
        sms: { available: false },
      },
    }),
  );
  await page.route("**/api/v1/auth/guest/", (route) =>
    route.fulfill({
      status: 201,
      json: {
        access: "token-session-B",
        refresh: "refresh-session-B",
        user: { id: "user-B", display_name: "SessionB", xp: 0, level: 1 },
        wallet: { balance: 5000, currency: "SIM" },
      },
    }),
  );
  await page.route("**/api/v1/auth/me/", (route) => {
    const auth = route.request().headers()["authorization"] || "";
    const isB = auth.includes("token-session-B");
    return route.fulfill({
      json: {
        id: isB ? "user-B" : "user-A",
        display_name: isB ? "SessionB" : "SessionA",
        phone: "340000001",
        level: 1,
        xp: 0,
        is_staff: false,
      },
    });
  });
  await page.route("**/api/v1/wallet/balance/", async (route) => {
    const auth = route.request().headers()["authorization"] || "";
    if (auth.includes("token-session-A")) {
      markSessionARequested();
      await sessionAGate;
      return route.fulfill({
        json: {
          account_id: 1,
          balance: 99999,
          held_balance: 0,
          currency: "SIM",
          mga_balance: 88000,
          mga_held_balance: 0,
        },
      });
    }
    if (failSessionB) {
      return route.fulfill({
        status: 503,
        json: { detail: "Panne temporaire du portefeuille." },
      });
    }
    return route.fulfill({
      json: {
        account_id: 2,
        balance: 5000,
        held_balance: 0,
        currency: "SIM",
        mga_balance: 12000,
        mga_held_balance: 0,
      },
    });
  });
  await page.route("**/api/v1/wallet/transactions/**", async (route) => {
    const auth = route.request().headers()["authorization"] || "";
    if (auth.includes("token-session-A")) {
      await sessionAGate;
      return route.fulfill({ json: { count: 0, results: [] } });
    }
    if (failSessionB) {
      return route.fulfill({ status: 503, json: { detail: "Erreur." } });
    }
    return route.fulfill({ json: { count: 0, results: [] } });
  });
  await page.route("**/api/v1/payments/intents/", async (route) => {
    const auth = route.request().headers()["authorization"] || "";
    if (auth.includes("token-session-A")) {
      await sessionAGate;
      return route.fulfill({ json: { results: [] } });
    }
    if (failSessionB) {
      return route.fulfill({ status: 503, json: { detail: "Erreur." } });
    }
    return route.fulfill({ json: { results: [] } });
  });

  await page.goto("/wallet");
  await sessionARequested;

  // In-SPA session switch (no full reload!): switch directly to Session B via /auth while Session A is still in-flight
  await page
    .getByRole("banner")
    .getByRole("link", { name: "Connexion" })
    .click();
  await page.getByRole("button", { name: /Accès direct invité/i }).click();
  await expect(page).toHaveURL(/\/$/, { timeout: 10000 });
  await page
    .getByRole("banner")
    .getByRole("link", { name: /Portefeuille/i })
    .click();
  await expect(page).toHaveURL(/\/wallet$/, { timeout: 10000 });
  await expect(page.getByTestId("wallet-mga-card")).toContainText("12");
  await expect(page.getByTestId("wallet-mga-card")).toContainText(
    "Solde disponible",
  );

  // Release delayed Session A response in the SAME SPA runtime -> Session B stays intact
  releaseSessionA();
  await page.waitForTimeout(300);
  await expect(page.getByTestId("wallet-mga-card")).toContainText("12");
  await expect(page.getByTestId("wallet-mga-card")).not.toContainText("88");

  // Trigger a refresh failure AFTER confirmed load -> stale state shown, deposit/withdraw disabled
  failSessionB = true;
  await page.getByRole("button", { name: /Historique/i }).click();
  await page.getByRole("button", { name: "Ariary (MGA)" }).click();

  await expect(page.getByRole("alert")).toContainText(
    /données potentiellement périmées/i,
  );
  await expect(page.getByTestId("wallet-mga-card")).toContainText(
    /peut être périmé/i,
  );
  await expect(
    page.getByRole("button", { name: /Simuler un dépôt \(Sandbox\)/i }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: /Simuler un retrait \(Sandbox\)/i }),
  ).toBeDisabled();

  // Recovery when service returns
  failSessionB = false;
  await page.getByRole("button", { name: /Réessayer/i }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByTestId("wallet-mga-card")).toContainText(
    "Solde disponible",
  );
  await expect(
    page.getByRole("button", { name: /Simuler un dépôt \(Sandbox\)/i }),
  ).toBeEnabled();
});

test("Audit P2: Wallet reflects server payment capabilities honestly (sandbox, unavailable, live)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await stubSignedInUser(page, "p2-pay");
  await page.route("**/api/v1/wallet/balance/", (route) =>
    route.fulfill({
      json: {
        account_id: 1,
        balance: 10000,
        held_balance: 0,
        currency: "SIM",
        mga_balance: 20000,
        mga_held_balance: 0,
      },
    }),
  );
  await page.route("**/api/v1/wallet/transactions/**", (route) =>
    route.fulfill({ json: { count: 0, results: [] } }),
  );
  await page.route("**/api/v1/payments/intents/", (route) =>
    route.fulfill({ json: { results: [] } }),
  );

  let mode: "sandbox" | "unavailable" | "live" = "sandbox";
  await page.route("**/api/v1/payments/capabilities/", (route) => {
    if (mode === "unavailable") {
      return route.fulfill({ status: 503, json: { detail: "Indisponible" } });
    }
    if (mode === "live") {
      return route.fulfill({
        json: {
          mode: "live",
          live_payments_enabled: true,
          sandbox_enabled: false,
          providers: [
            { id: "mvola", label: "MVola (Telma)" },
            { id: "orange", label: "Orange Money" },
            { id: "airtel", label: "Airtel Money" },
          ],
          min_amount: 1000,
          currency: "MGA",
        },
      });
    }
    return route.fulfill({
      json: {
        mode: "sandbox",
        live_payments_enabled: false,
        sandbox_enabled: true,
        sandbox_webhooks_enabled: false,
        providers: [
          { id: "mvola", label: "MVola (Telma)" },
          { id: "orange", label: "Orange Money" },
          { id: "airtel", label: "Airtel Money" },
        ],
        min_amount: 1000,
        currency: "MGA",
      },
    });
  });

  // 1. Sandbox mode (real current backend)
  await page.goto("/wallet");
  await expect(page.getByTestId("wallet-payment-mode-banner")).toContainText(
    /Mode sandbox uniquement/i,
  );
  await expect(page.getByTestId("wallet-payment-card")).toContainText(
    /Paiements réels désactivés/i,
  );
  await expect(page.getByTestId("wallet-payment-card")).not.toContainText(
    /Mobile Money Réel/i,
  );
  await page
    .getByRole("button", { name: /Simuler un dépôt \(Sandbox\)/i })
    .click();
  await expect(page.getByText(/Simuler un dépôt en Ariary/i)).toBeVisible();
  await expect(
    page
      .getByText(/Aucun Push USSD réel et aucun débit Mobile Money réel/i)
      .first(),
  ).toBeVisible();
  await page.getByRole("button", { name: /Annuler/i }).click();

  // 2. Unavailable capabilities -> never claims real payments active, disables actions
  mode = "unavailable";
  await page.reload();
  await expect(page.getByTestId("wallet-payment-mode-banner")).toContainText(
    /Service Mobile Money indisponible/i,
  );
  await expect(
    page
      .locator(".wallet-header-actions")
      .getByRole("button", { name: /Paiements indisponibles/i }),
  ).toBeDisabled();
  await expect(
    page
      .locator(".wallet-header-actions")
      .getByRole("button", { name: /Retrait indisponible/i }),
  ).toBeDisabled();

  // 3. Server-attested live mode -> live copy shown
  mode = "live";
  await page.reload();
  await expect(page.getByTestId("wallet-payment-card")).toContainText(
    /Opérations Mobile Money/i,
  );
  await expect(
    page.getByRole("button", { name: /Déposer \(Mobile Money\)/i }),
  ).toBeEnabled();
  await expect(
    page.getByRole("button", { name: /Retirer mes gains/i }),
  ).toBeEnabled();
});

test("Audit P3: Lobby distinguishes loading, confirmed empty, initial error, stale-after-empty, stale-after-non-empty, and recovery", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let releaseInitial!: () => void;
  const initialGate = new Promise<void>((resolve) => {
    releaseInitial = resolve;
  });
  let state: "initial-load" | "empty" | "fail" | "non-empty" = "initial-load";

  await page.route("**/api/v1/games/tables/**", async (route) => {
    if (state === "initial-load") {
      await initialGate;
      return route.fulfill({ json: { results: [] } });
    }
    if (state === "empty") {
      return route.fulfill({ json: { results: [] } });
    }
    if (state === "fail") {
      return route.fulfill({
        status: 503,
        json: { detail: "Service indisponible" },
      });
    }
    return route.fulfill({
      json: {
        results: [
          {
            id: "tbl-fresh-1",
            table_code: "LUDO-FRESH",
            name: "Ludo Confirmé",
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

  // 1. Initial loading — never shows 0 tables
  await page.goto("/lobby/ludo");
  await expect(page.locator(".game-lobby-table-heading")).toContainText(
    "Chargement…",
  );
  expect(
    await page.locator(".game-lobby-table-heading").innerText(),
  ).not.toMatch(/0\s+table/i);

  // 2. Confirmed empty list
  state = "empty";
  releaseInitial();
  await expect(
    page.getByText("Aucune table disponible pour le moment."),
  ).toBeVisible();
  await expect(page.locator(".game-lobby-table-heading")).toContainText(
    "0 tables",
  );

  // 3. Refresh failure AFTER confirmed empty list -> stale banner + Réessayer, NOT current "0 tables" / "Aucune table disponible"
  state = "fail";
  await page.evaluate(() => {
    window.dispatchEvent(new Event("online"));
  });
  await expect(page.locator(".lobby-stale-banner")).toBeVisible();
  await expect(page.locator(".lobby-stale-banner")).toContainText(
    /la dernière liste connue était vide et peut être périmée/i,
  );
  await expect(
    page.getByText("Aucune table disponible pour le moment."),
  ).toHaveCount(0);
  await expect(page.locator(".game-lobby-table-heading")).not.toContainText(
    "0 tables",
  );

  // 4. Service recovery -> confirmed non-empty list
  state = "non-empty";
  await page
    .locator(".lobby-stale-banner")
    .getByRole("button", { name: /Réessayer/i })
    .click();
  await expect(page.getByText("Ludo Confirmé")).toBeVisible();
  await expect(page.locator(".lobby-stale-banner")).toHaveCount(0);

  // 5. Refresh failure AFTER non-empty list -> preserves table + stale banner + Réessayer
  state = "fail";
  await page.evaluate(() => {
    window.dispatchEvent(new Event("online"));
  });
  await expect(page.getByText("Ludo Confirmé")).toBeVisible();
  await expect(page.locator(".lobby-stale-banner")).toBeVisible();
  await expect(page.locator(".lobby-stale-banner")).toContainText(
    /cette liste de tables peut être périmée/i,
  );

  // 6. Final recovery clears stale banner
  state = "non-empty";
  await page
    .locator(".lobby-stale-banner")
    .getByRole("button", { name: /Réessayer/i })
    .click();
  await expect(page.locator(".lobby-stale-banner")).toHaveCount(0);
});

test("Audit P4: /terms preserves contextual next journey back to /auth and rejects external redirects", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/v1/auth/methods/", (route) =>
    route.fulfill({
      json: {
        default_channel: "email",
        email: { available: true },
        sms: { available: false },
      },
    }),
  );

  const journeys = [
    {
      next: "/lobby/domino?action=join-private",
      expectedContext: /rejoindre une table privée de Domino Double-Six/i,
    },
    {
      next: "/lobby/belote?action=create",
      expectedContext: /créer une table de Belote Malagasy/i,
    },
    {
      next: "/lobby/ludo?action=matchmaking",
      expectedContext: /rechercher des adversaires de Ludo Mada/i,
    },
    {
      next: "/wallet",
      expectedContext: /consulter vos soldes MGA \/ SIM/i,
    },
  ];

  for (const j of journeys) {
    await page.goto(`/auth?next=${encodeURIComponent(j.next)}`);
    await expect(page.getByText(j.expectedContext)).toBeVisible();
    await page.getByRole("link", { name: /conditions du club/i }).click();
    await expect(page).toHaveURL(
      new RegExp(
        `/terms\\?next=${encodeURIComponent(j.next).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`,
      ),
    );
    await expect(
      page.getByRole("heading", {
        name: /Conditions générales d’utilisation/i,
      }),
    ).toBeVisible();
    await page.getByRole("link", { name: /Retour à la connexion/i }).click();
    await expect(page).toHaveURL(
      new RegExp(
        `/auth\\?next=${encodeURIComponent(j.next).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`,
      ),
    );
    await expect(page.getByText(j.expectedContext)).toBeVisible();
  }

  // External redirect rejected on /terms
  await page.goto("/terms?next=https%3A%2F%2Fevil.example%2Fphish");
  await expect(
    page.getByRole("link", { name: /Retour à la connexion/i }),
  ).toHaveAttribute("href", "/auth");
});

test("Audit P5: Malagasy rendering covers Wallet, Auth contextual messages, Terms, and stale Lobby", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    localStorage.setItem("i18nextLng", "mg");
  });
  await page.route("**/api/v1/payments/capabilities/", (route) =>
    route.fulfill({
      json: {
        mode: "sandbox",
        live_payments_enabled: false,
        sandbox_enabled: true,
        providers: [],
        min_amount: 1000,
        currency: "MGA",
      },
    }),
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

  // Wallet visitor in Malagasy
  await page.goto("/wallet");
  await expect(
    page.getByText(/Ilaina ny fidirana mba hijerena ny volanao/i),
  ).toBeVisible();
  await expect(page.getByTestId("wallet-payment-mode-banner")).toContainText(
    /Fomba sandbox ihany/i,
  );
  await expect(page.getByTestId("wallet-payment-card")).toContainText(
    /Tsy mandeha ny fandoavana tena izy/i,
  );
  await expect(page.getByTestId("wallet-mga-card")).toContainText(
    /Midira mba hijerena ny volanao/i,
  );

  // Auth contextual private-code & Terms in Malagasy
  await page.goto(
    `/auth?next=${encodeURIComponent("/lobby/domino?action=join-private")}`,
  );
  await expect(
    page.getByText(/hidirana amin'ny latabatra manokana Domino Double-Six/i),
  ).toBeVisible();
  await expect(
    page.getByText(/Tsy azo ampiasaina ankehitriny ny SMS/i),
  ).toBeVisible();
  await page.getByRole("link", { name: /fepetran'ny klioba/i }).click();
  await expect(
    page.getByRole("heading", { name: /Fepetra ankapobeny fampiasana/i }),
  ).toBeVisible();
  await page
    .getByRole("link", { name: /Hiverina any amin’ny fidirana/i })
    .click();
  await expect(page).toHaveURL(/\/auth\?next=.*join-private/);
});

test("Audit P6: Guest access shows clear error on 503 for protected private-code flow and succeeds on retry", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/v1/auth/methods/", (route) =>
    route.fulfill({
      json: {
        default_channel: "email",
        email: { available: true },
        sms: { available: false },
      },
    }),
  );
  await page.route("**/api/v1/games/tables/**", (route) =>
    route.fulfill({ json: { results: [] } }),
  );
  await page.route("**/api/v1/games/table-capabilities/", (route) =>
    route.fulfill({ json: { games: { domino: { players: [2, 4] } } } }),
  );

  let failGuest = true;
  await page.route("**/api/v1/auth/guest/", (route) => {
    if (failGuest) {
      return route.fulfill({
        status: 503,
        json: { detail: "Service invité momentanément indisponible." },
      });
    }
    return route.fulfill({
      status: 201,
      json: {
        access: makeFutureJwt({ sub: "guest-srv-1", role: "player" }),
        refresh: "guest-refresh-1",
        user: {
          id: "guest-srv-1",
          display_name: "Joueur Invité",
          xp: 0,
          level: 1,
        },
        wallet: { balance: 10000, currency: "SIM" },
      },
    });
  });

  await page.goto(
    `/auth?next=${encodeURIComponent("/lobby/domino?action=join-private")}`,
  );
  await page.getByRole("button", { name: /Accès direct invité/i }).click();

  // Must NOT fake success or navigate away on 503
  await expect(page.getByTestId("auth-guest-error")).toBeVisible();
  await expect(page.getByTestId("auth-guest-error")).toContainText(
    /Une session serveur est requise/i,
  );
  await expect(page).toHaveURL(/\/auth\?next=.*domino.*join-private/);
  await expect(page.getByText(/Bienvenue au club/i)).toHaveCount(0);
  // Must NOT offer silent local bypass for protected private-code action
  await expect(
    page.getByRole("button", { name: /visiteur local/i }),
  ).toHaveCount(0);
  const storedToken = await page.evaluate(() =>
    localStorage.getItem("mdg_access_token"),
  );
  expect(storedToken).toBeNull();

  // Retry succeeds when server recovers -> navigates to Domino lobby & opens private-code modal
  failGuest = false;
  await page.getByRole("button", { name: /Réessayer l’accès invité/i }).click();
  await expect(page).toHaveURL(/\/lobby\/domino/, { timeout: 10000 });
  await expect(page.getByRole("dialog")).toBeVisible();
});
