import { expect, test, type Page } from "@playwright/test";

test("Ludo announces forced moves in its recent action history", async ({
  page,
}) => {
  await stubGameApis(page);
  await page.goto("/game/ludo/EMERALD-01");
  await expectCanonicalJoin(page);
  await page.evaluate(() => {
    const socket = (
      window as Window & {
        __wsInstances: Array<{
          onmessage: ((event: MessageEvent<string>) => void) | null;
        }>;
      }
    ).__wsInstances.at(-1);
    const players = ["e2e-user", "p2"].map((id, color) => ({
      id,
      color,
      score: 0,
      pawns: Array.from({ length: 4 }, (_, index) => ({
        id: index,
        state: "base",
        position: -1,
      })),
    }));
    for (const message of [
      {
        type: "state",
        sequence: 10,
        payload: {
          table_id: "table-emerald",
          game_type: "ludo",
          players: {},
          game_state: {
            players,
            current: 0,
            can_roll: true,
            can_move: false,
            valid_moves: [],
            last_roll: 0,
            finished: false,
          },
        },
      },
      {
        type: "action",
        action: "move_pawn",
        player_id: "e2e-user",
        sequence: 11,
        payload: { automatic: true, pawn_id: 0 },
      },
    ])
      socket?.onmessage?.(
        new MessageEvent("message", { data: JSON.stringify(message) }),
      );
  });
  await page.getByText("Actions récentes", { exact: true }).click();
  await expect(page.locator(".board-action-history")).toContainText(
    "Déplacement pion · Automatique",
  );
  await page.evaluate(() => {
    const socket = (
      window as Window & {
        __wsInstances: Array<{
          onmessage: ((event: MessageEvent<string>) => void) | null;
        }>;
      }
    ).__wsInstances.at(-1);
    socket?.onmessage?.(
      new MessageEvent("message", {
        data: JSON.stringify({
          type: "error",
          table_id: "table-emerald",
          payload: "table is closed",
        }),
      }),
    );
    socket?.onmessage?.(
      new MessageEvent("message", {
        data: JSON.stringify({
          type: "state",
          sequence: 12,
          payload: {
            game_state: {
              players: [],
              current: 0,
              can_roll: true,
              finished: false,
            },
          },
        }),
      }),
    );
  });
  await expect(
    page.getByText(
      "Cette partie est terminée après le départ ou la déconnexion prolongée d’un joueur.",
    ),
  ).toBeVisible();
});

const table = {
  id: "table-emerald",
  table_code: "EMERALD-01",
  name: "Table Émeraude",
  game_type: "poker" as const,
  stakes: "50 / 100",
  max_players: 6,
  player_count: 2,
  status: "running" as const,
  is_private: false,
};

const tablesPayload = { results: [table] };

async function stubGameApis(page: Page) {
  await page.addInitScript(() => {
    const messages: string[] = [];
    class MockWebSocket {
      static CONNECTING = 0;
      static OPEN = 1;
      static CLOSING = 2;
      static CLOSED = 3;
      static instances: MockWebSocket[] = [];
      id = MockWebSocket.instances.length;
      onopen: (() => void) | null = null;
      onclose: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onmessage: ((event: MessageEvent<string>) => void) | null = null;
      readyState = MockWebSocket.CONNECTING;
      joined = false;

      constructor(public url: string) {
        MockWebSocket.instances.push(this);
        window.setTimeout(() => {
          if (this.readyState !== MockWebSocket.CONNECTING) return;
          this.readyState = MockWebSocket.OPEN;
          this.onopen?.();
        }, 0);
      }

      send(message: string) {
        messages.push(message);
        try {
          const payload = JSON.parse(message) as {
            type?: string;
            table_id?: string;
          };
          if (payload.type === "join") {
            this.joined = true;
            localStorage.setItem("e2e_last_join_instance", String(this.id));
            this.onmessage?.(
              new MessageEvent("message", {
                data: JSON.stringify({
                  type: "state",
                  table_id: payload.table_id,
                  sequence: 4,
                  payload: {
                    table_id: payload.table_id,
                    game_type: "poker",
                    players: [
                      {
                        id: "e2e-user",
                        name: "Miora",
                        stack: 10000,
                        is_bot: false,
                      },
                      {
                        id: "poker-bot-1",
                        name: "IA Démo · Tovo",
                        stack: 10000,
                        is_bot: true,
                      },
                      {
                        id: "poker-bot-2",
                        name: "IA Démo · Rija",
                        stack: 10000,
                        is_bot: true,
                      },
                    ],
                    game_state: {
                      players: [],
                      community: [],
                      pot: 0,
                      current: 0,
                      phase: "preflop",
                    },
                  },
                }),
              }),
            );
            window.setTimeout(() => {
              this.onmessage?.(
                new MessageEvent("message", {
                  data: JSON.stringify({
                    type: "action",
                    action: "call",
                    player_id: "poker-bot-1",
                    sequence: 5,
                    payload: {
                      action: "call",
                      amount: 100,
                      phase: "preflop",
                      pot_after: 300,
                    },
                  }),
                }),
              );
              this.onmessage?.(
                new MessageEvent("message", {
                  data: JSON.stringify({
                    type: "action",
                    action: "street_changed",
                    sequence: 6,
                    payload: {
                      from: "preflop",
                      phase: "flop",
                      community: [
                        { rank: 14, suit: 3 },
                        { rank: 13, suit: 2 },
                        { rank: 10, suit: 1 },
                      ],
                      pot_after: 300,
                    },
                  }),
                }),
              );
              this.onmessage?.(
                new MessageEvent("message", {
                  data: JSON.stringify({
                    type: "state",
                    sequence: 8,
                    payload: {
                      players: [
                        {
                          id: "e2e-user",
                          name: "Miora",
                          stack: 10200,
                          is_bot: false,
                        },
                        {
                          id: "poker-bot-1",
                          name: "IA Démo · Tovo",
                          stack: 9800,
                          is_bot: true,
                        },
                      ],
                      game_state: {
                        players: [
                          {
                            id: "e2e-user",
                            seat: 0,
                            stack: 9700,
                            folded: false,
                            cards: [
                              { rank: 2, suit: 1 },
                              { rank: 2, suit: 2 },
                            ],
                          },
                          {
                            id: "poker-bot-1",
                            seat: 1,
                            stack: 9800,
                            folded: false,
                            cards: [
                              { rank: 13, suit: 0 },
                              { rank: 12, suit: 0 },
                            ],
                          },
                        ],
                        community: [
                          { rank: 2, suit: 0 },
                          { rank: 5, suit: 1 },
                          { rank: 9, suit: 2 },
                          { rank: 11, suit: 3 },
                          { rank: 14, suit: 0 },
                        ],
                        pot: 500,
                        current: -1,
                        phase: "showdown",
                        winners: ["e2e-user"],
                        revealed_cards: {
                          "e2e-user": [
                            { rank: 2, suit: 1 },
                            { rank: 2, suit: 2 },
                          ],
                          "poker-bot-1": [
                            { rank: 13, suit: 0 },
                            { rank: 12, suit: 0 },
                          ],
                        },
                      },
                    },
                  }),
                }),
              );
              this.onmessage?.(
                new MessageEvent("message", {
                  data: JSON.stringify({
                    type: "action",
                    action: "showdown",
                    sequence: 9,
                    payload: {
                      winners: ["e2e-user"],
                      pot: 500,
                      revealed_cards: {
                        "e2e-user": [
                          { rank: 14, suit: 3 },
                          { rank: 14, suit: 2 },
                        ],
                      },
                    },
                  }),
                }),
              );
            }, 20);
          }
          if (payload.type === "leave")
            localStorage.setItem("e2e_last_leave", message);
        } catch {
          // Ignore malformed test messages; the in-memory log still captures them.
        }
      }

      close() {
        if (this.readyState === MockWebSocket.CLOSED) return;
        this.readyState = MockWebSocket.CLOSED;
        this.onclose?.();
      }
    }
    Object.assign(window, {
      __wsMessages: messages,
      __wsInstances: MockWebSocket.instances,
    });
    Object.assign(window, { WebSocket: MockWebSocket });
  });
  await page.addInitScript(() => {
    localStorage.setItem("mdg_access_token", "e2e-token");
    localStorage.setItem("mdg_refresh_token", "e2e-refresh");
  });
  await page.route("**/api/v1/auth/me/", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        id: "e2e-user",
        display_name: "Miora",
        phone: "340000000",
        xp: 0,
        level: 1,
        is_staff: false,
      }),
    }),
  );
  await page.route("**/api/v1/games/tables/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(tablesPayload),
    }),
  );
  await page.route("**/api/v1/games/tables/table-emerald/join/", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        table,
        created: false,
        admission_token: "e2e-admission",
      }),
    }),
  );
  await page.route("**/api/v1/games/tables/*/admission/", (route) =>
    route.fulfill({
      json: {
        table,
        table_id: table.id,
        admission_token: "e2e-admission",
        role: "spectator",
      },
    }),
  );
  await page.route("**/api/v1/games/bot-simulations/", (route) =>
    route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({
        admission_token: "e2e-admission",
        session_id: "session-1",
        table_id: "table-bot",
        table_code: "BOT-POKER-001",
        game_type: "poker",
        mode: "DEMO_AI",
        profile: "balanced",
        status: "running",
        bots: [
          {
            bot_key: "poker-bot-1",
            display_name: "IA Démo · Tovo",
            seat_index: 1,
            profile: "balanced",
            is_bot: true,
          },
          {
            bot_key: "poker-bot-2",
            display_name: "IA Démo · Rija",
            seat_index: 2,
            profile: "balanced",
            is_bot: true,
          },
          {
            bot_key: "poker-bot-3",
            display_name: "IA Démo · Saholy",
            seat_index: 3,
            profile: "balanced",
            is_bot: true,
          },
        ],
        created_at: "2026-08-13T10:00:00Z",
      }),
    }),
  );
  await page.route("**/api/v1/social/tables/**/chat/", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ results: [] }),
    }),
  );
}

async function expectCanonicalJoin(
  page: Page,
  expectedTableId = "table-emerald",
) {
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const messages = (
            window as Window & { __wsMessages: string[] }
          ).__wsMessages.map(JSON.parse) as Array<{
            type?: string;
            table_id?: string;
          }>;
          const instances = (
            window as Window & {
              __wsInstances: Array<{
                readyState: number;
                id: number;
                joined: boolean;
              }>;
            }
          ).__wsInstances;
          const joins = messages.filter((message) => message.type === "join");
          return {
            activeSocketOpen: instances.at(-1)?.readyState === 1,
            activeSocketJoined: instances.at(-1)?.joined === true,
            latestJoin: joins.at(-1),
          };
        }),
      { timeout: 12_000 },
    )
    .toMatchObject({
      activeSocketOpen: true,
      activeSocketJoined: true,
      latestJoin: { type: "join", table_id: expectedTableId },
    });
}

test("expose spectator and demo AI journeys from the lobby", async ({
  page,
}) => {
  await stubGameApis(page);
  await page.goto("/lobby");

  await expect(
    page.getByRole("link", { name: "Mode spectateur", exact: true }),
  ).toHaveAttribute("href", /mode=spectator/);
  await expect(
    page.getByRole("button", { name: "Partie Rapide", exact: true }),
  ).toBeVisible();

  await page
    .getByRole("link", { name: "Mode spectateur", exact: true })
    .click();
  await expect(page).toHaveURL(/mode=spectator/);
  await expect(page.getByText("Mode spectateur")).toBeVisible();
  await expect(page.getByText(/lecture seule/i).first()).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Se coucher|Vérifier|Miser/i }),
  ).toHaveCount(0);
});

test("starts a real declared demo AI session from the lobby", async ({
  page,
}) => {
  await stubGameApis(page);
  await page.goto("/lobby");
  await page
    .getByRole("button", { name: "Partie Rapide", exact: true })
    .click();
  await page.getByRole("button", { name: "♠ Poker", exact: true }).click();
  await page.getByRole("button", { name: /Démarrer contre les Bots/i }).click();
  await expect(page).toHaveURL(/\/game\/poker\/BOT-POKER-001\?mode=demo_ai/);
  await expect(page.getByText("Démo contre l’IA")).toBeVisible();
  // The URL keeps the human-readable table code; the socket uses the
  // engine-owned table id returned by the simulation API.
  await expectCanonicalJoin(page, "table-bot");
  await expect(page.getByText(/IA Démo · Tovo/i).first()).toBeVisible();
  await expect(page.locator(".game-room")).toBeVisible();
});

test("shows bot actions with amount and pot in the live action log", async ({
  page,
}) => {
  await stubGameApis(page);
  await page.goto("/game/poker/EMERALD-01");
  await expect(page.getByText("IA Démo · Tovo").first()).toBeVisible();
  await expect(page.locator(".action-log")).toContainText("Suit");
  await expect(page.locator(".action-log")).toContainText("100");
  await expect(page.locator(".action-log")).toContainText("pot 300");
  await expect(page.locator(".action-log")).toContainText("Flop distribué");
  await expect(page.locator(".action-log")).toContainText("Showdown");
  await expect(page.locator(".showdown-board-wrap")).toContainText("2");
  await expect(page.locator(".showdown-board-wrap .playing-card")).toHaveCount(
    5,
  );
  await expect(page.locator(".showdown-board-wrap")).toContainText("A");
  await expect(page.locator(".showdown-players")).toContainText("K");
  await page.getByRole("button", { name: "Fermer les résultats" }).click();
  await page.getByRole("button", { name: /Voir l’historique/i }).click();
  await expect(page.locator(".action-history")).toBeVisible();
  await expect(page.locator(".action-history")).toContainText(
    "Historique de la main",
  );
  await expect(page.locator(".action-history")).toContainText("Suit");
});

test("keeps poker actions visible across state updates", async ({ page }) => {
  await stubGameApis(page);
  await page.goto("/game/poker/EMERALD-01");
  await expectCanonicalJoin(page);
  await expect(page.locator(".action-log")).toContainText("Suit");
  await expect(page.locator(".action-log")).toContainText("Flop distribué");
});

test("joins a table, sends leave, and returns to the lobby", async ({
  page,
}) => {
  await stubGameApis(page);
  await page.goto("/game/poker/EMERALD-01");
  await expectCanonicalJoin(page);
  await page.getByRole("button", { name: "Fermer les résultats" }).click();

  await page
    .getByRole("button", { name: "Quitter la table", exact: true })
    .click();
  await page
    .getByRole("button", { name: /Quitter la table immédiatement/i })
    .click();
  await expect(page).toHaveURL(/\/lobby(\/poker)?$/, { timeout: 5_000 });
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const messages = (
            window as Window & { __wsMessages: string[] }
          ).__wsMessages.map(JSON.parse) as Array<{ type?: string }>;
          return messages.filter((message) => message.type === "leave").length;
        }),
      { timeout: 5_000 },
    )
    .toBeGreaterThan(0);
  const messages = await page.evaluate(() =>
    (window as Window & { __wsMessages: string[] }).__wsMessages.map(
      JSON.parse,
    ),
  );
  expect(messages.some((message) => message.type === "join")).toBeTruthy();
  const leaveMessage = JSON.parse(
    await page.evaluate(() => {
      const messages = (
        window as Window & { __wsMessages: string[] }
      ).__wsMessages.map(JSON.parse) as Array<{
        type?: string;
        table_id?: string;
      }>;
      return JSON.stringify(
        messages.findLast((message) => message.type === "leave"),
      );
    }),
  );
  expect(leaveMessage).toMatchObject({ type: "leave" });
  expect(leaveMessage.table_id).toBeTruthy();
});

test("reconnects the table socket after a transient disconnect", async ({
  page,
}) => {
  await stubGameApis(page);
  await page.goto("/game/poker/EMERALD-01");
  await expectCanonicalJoin(page);

  await page.evaluate(() => {
    const instances = (
      window as Window & { __wsInstances: Array<{ close: () => void }> }
    ).__wsInstances;
    instances.at(-1)?.close();
  });
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            (window as Window & { __wsInstances: unknown[] }).__wsInstances
              .length,
        ),
      { timeout: 12_000 },
    )
    .toBeGreaterThan(1);
  await expectCanonicalJoin(page);

  const messages = await page.evaluate(() =>
    (window as Window & { __wsMessages: string[] }).__wsMessages.map(
      JSON.parse,
    ),
  );
  expect(
    messages.filter((message) => message.type === "join").length,
  ).toBeGreaterThanOrEqual(2);
  expect(messages.some((message) => message.type === "sync")).toBeTruthy();
  expect(
    messages.filter((message) => message.type === "join").at(-1),
  ).toMatchObject({ sequence: 9 });
});

test("ignores stale sockets and stops after table closure", async ({ page }) => {
  await stubGameApis(page);
  await page.goto("/game/poker/EMERALD-01");
  await expectCanonicalJoin(page);

  const initial = await page.evaluate(() => {
    const sockets = (
      window as Window & { __wsInstances: Array<{ readyState: number }> }
    ).__wsInstances;
    window.dispatchEvent(new Event("offline"));
    return sockets.length;
  });
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as Window & { __wsInstances: Array<{ readyState: number }> })
            .__wsInstances.at(-1)?.readyState,
      ),
    )
    .toBe(3);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as Window & { __wsInstances: unknown[] }).__wsInstances.length,
      ),
    )
    .toBeGreaterThan(initial);
  await expectCanonicalJoin(page);

  const current = await page.evaluate((index) => {
    const sockets = (
      window as Window & {
        __wsInstances: Array<{
          onmessage: ((event: MessageEvent<string>) => void) | null;
        }>;
      }
    ).__wsInstances;
    sockets[index - 1]?.onmessage?.(
      new MessageEvent("message", {
        data: JSON.stringify({
          type: "error",
          table_id: "table-emerald",
          payload: "table is closed",
        }),
      }),
    );
    return sockets.length;
  }, initial);
  await expect(page.locator(".game-room")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Table terminée" })).toHaveCount(
    0,
  );

  await page.evaluate(() => {
    const sockets = (
      window as Window & {
        __wsInstances: Array<{
          onmessage: ((event: MessageEvent<string>) => void) | null;
        }>;
      }
    ).__wsInstances;
    sockets.at(-1)?.onmessage?.(
      new MessageEvent("message", {
        data: JSON.stringify({
          type: "error",
          table_id: "table-emerald",
          payload: "table is closed",
        }),
      }),
    );
  });
  await expect(page.getByRole("heading", { name: "Table terminée" })).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  // Observe beyond the first reconnect backoff, not just the immediate event.
  await page.waitForTimeout(2600);
  await expect
    .poll(() =>
      page.evaluate(() => {
        const sockets = (
          window as Window & { __wsInstances: Array<{ readyState: number }> }
        ).__wsInstances;
        return { count: sockets.length, lastState: sockets.at(-1)?.readyState };
      }),
    )
    .toEqual({ count: current, lastState: 3 });
});
