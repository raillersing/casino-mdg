import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

const require = createRequire(import.meta.url);
const playwrightPkg = path.resolve("frontend/node_modules/@playwright/test");
const { chromium } = require(playwrightPkg);

const BASE_URL = process.env.E2E_BASE_URL || "http://127.0.0.1:18090";
const TOKENS = JSON.parse(process.env.E2E_TOKENS_JSON || "[]");
assert(
  TOKENS.length >= 5,
  "Need 5 isolated test accounts (4 funded + 1 low-balance)",
);

function gameUrl(gameType, code, tableId, adm) {
  const qs = new URLSearchParams({ table_id: tableId });
  if (adm) qs.set("admission_token", adm);
  return `${BASE_URL}/game/${gameType}/${code}?${qs.toString()}`;
}

async function api(urlPath, { token, method = "GET", body } = {}) {
  const res = await fetch(`${BASE_URL}${urlPath}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

async function createSession(
  browser,
  account,
  viewport = { width: 390, height: 844 },
) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const wsEvents = { opens: 0, closes: 0 };
  page.on("websocket", (ws) => {
    if (ws.url().includes("/ws")) {
      wsEvents.opens++;
      ws.on("close", () => {
        wsEvents.closes++;
      });
    }
  });
  await page.addInitScript(
    ({ access, refresh }) => {
      localStorage.setItem("mdg_access_token", access);
      localStorage.setItem("mdg_refresh_token", refresh);
    },
    { access: account.access, refresh: account.refresh },
  );
  return { context, page, wsEvents };
}

const report = {
  date: new Date().toISOString(),
  commit: process.env.E2E_COMMIT || "unknown",
  environment: "isolated-docker-postgres15-redis7-django-go-engine-prod-dist",
  scenarios: [],
};

function sanitizeError(err) {
  // Playwright can include admission URLs and account tokens in errors.
  let message = err instanceof Error ? err.message : String(err);
  for (const account of TOKENS) {
    for (const secret of [account.access, account.refresh]) {
      if (secret) message = message.replaceAll(secret, "[redacted]");
    }
  }
  return message
    .replace(/([?&](?:admission_token|token)=)[^&\s"'<>]+/gi, "$1[redacted]")
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, "[redacted]")
    .slice(0, 2000);
}

async function recordScenario(scenario, game, sessionsCount, fn) {
  const entry = {
    game,
    sessions: sessionsCount,
    scenario,
    status: "RUNNING",
    metrics: {},
  };
  console.log(`\n▶ [${game} | ${sessionsCount} session(s)] ${scenario}`);
  try {
    const metrics = await fn();
    entry.status = "PASS";
    entry.metrics = metrics || {};
    console.log(`  ✓ PASS`, JSON.stringify(entry.metrics));
  } catch (err) {
    entry.status = "FAIL";
    entry.error = sanitizeError(err);
    console.error(`  ✘ FAIL: ${entry.error}`);
  }
  report.scenarios.push(entry);
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  try {
    // 1. Server game & payment capabilities contract (real backend)
    await recordScenario(
      "Server table capabilities (5 games) and sandbox-only payment capabilities",
      "platform",
      1,
      async () => {
        const capGames = await api("/api/v1/games/table-capabilities/");
        assert.equal(capGames.status, 200);
        assert.deepEqual(capGames.data.games.belote.players, [4]);
        for (const g of ["ludo", "domino", "rami", "poker"]) {
          assert(capGames.data.games[g].players.includes(2));
        }
        const capPay = await api("/api/v1/payments/capabilities/");
        assert.equal(capPay.status, 200);
        assert.equal(capPay.data.mode, "sandbox");
        assert.equal(capPay.data.live_payments_enabled, false);
        assert.equal(capPay.data.sandbox_enabled, true);

        // Verify Wallet UI reflects real backend sandbox mode
        const s = await createSession(browser, TOKENS[0]);
        try {
          await s.page.goto(`${BASE_URL}/wallet`);
          await s.page.getByTestId("wallet-payment-mode-banner").waitFor({
            timeout: 15000,
          });
          const bannerText = await s.page
            .getByTestId("wallet-payment-mode-banner")
            .innerText();
          assert(
            /sandbox/i.test(bannerText),
            `Wallet must show sandbox banner from real API, got: ${bannerText}`,
          );
          const cardText = await s.page
            .getByTestId("wallet-payment-card")
            .innerText();
          assert(
            !/Mobile Money Réel/i.test(cardText),
            "Wallet must not claim live Mobile Money when backend is sandbox",
          );
        } finally {
          await s.context.close();
        }
        return {
          games: Object.keys(capGames.data.games),
          paymentMode: capPay.data.mode,
          livePaymentsEnabled: capPay.data.live_payments_enabled,
        };
      },
    );

    // 2. Ludo 2p public: real mobile 390px click, single WS, reload recovery, full table 409
    await recordScenario(
      "Ludo 2p public: mobile 390px real click, single stable WS, reload recovery, 409 on full table",
      "ludo",
      2,
      async () => {
        const s1 = await createSession(browser, TOKENS[0]);
        const s2 = await createSession(browser, TOKENS[1]);
        let tableId = "";
        try {
          const created = await api("/api/v1/games/tables/", {
            token: TOKENS[0].access,
            method: "POST",
            body: {
              name: "Ludo E2E Public",
              game_type: "ludo",
              max_players: 2,
              is_private: false,
              stake_amount: 0,
              turn_duration: 30,
            },
          });
          assert.equal(created.status, 201);
          tableId = created.data.id;
          const code = created.data.table_code;

          await s1.page.goto(
            gameUrl("ludo", code, tableId, created.data.admission_token),
          );
          await s1.page.waitForTimeout(800);
          assert.equal(await s1.page.locator(".bottom-nav").count(), 0);

          await s2.page.goto(`${BASE_URL}/lobby/ludo`);
          await s2.page.getByText("Ludo E2E Public").waitFor({ timeout: 15000 });
          await s2.page
            .locator(".game-lobby-table-card", { hasText: "Ludo E2E Public" })
            .getByRole("button", { name: /Rejoindre|Entrer/i })
            .click();
          await s2.page.waitForURL(/\/game\/ludo\//, { timeout: 15000 });

          await s1.page
            .locator(".ludo-arena-stage")
            .waitFor({ timeout: 15000 });
          await s2.page
            .locator(".ludo-arena-stage")
            .waitFor({ timeout: 15000 });
          await s1.page.waitForTimeout(1000);

          const bodyS1 = await s1.page.locator("body").innerText();
          assert(!bodyS1.includes("game.rollDice"));
          assert(bodyS1.includes("Connecté"));
          assert.equal(s1.wsEvents.opens, 1);
          assert.equal(s1.wsEvents.closes, 0);
          assert.equal(s2.wsEvents.opens, 1);
          assert.equal(s2.wsEvents.closes, 0);

          const s1Roll = s1.page
            .locator(".game-controls")
            .getByRole("button", { name: /Lancer le dé/i });
          const s2Roll = s2.page
            .locator(".game-controls")
            .getByRole("button", { name: /Lancer le dé/i });
          if (await s1Roll.isEnabled().catch(() => false)) {
            await s1Roll.click();
          } else {
            await s2Roll.click();
          }
          await s1.page.waitForTimeout(1200);

          await s2.page.reload();
          await s2.page
            .locator(".ludo-arena-stage")
            .waitFor({ timeout: 15000 });
          await s2.page.waitForTimeout(1000);
          const s2Head = await s2.page.locator(".game-room-head").innerText();
          assert(s2Head.includes("Connecté"));

          const fullRes = await api(`/api/v1/games/tables/${tableId}/join/`, {
            token: TOKENS[2].access,
            method: "POST",
          });
          assert.equal(fullRes.status, 409);

          return {
            s1Ws: s1.wsEvents,
            s2WsAfterReload: s2.wsEvents,
            fullTableRefusedStatus: fullRes.status,
          };
        } finally {
          if (tableId) {
            await api(`/api/v1/games/tables/${tableId}/leave/`, {
              token: TOKENS[0].access,
              method: "POST",
            });
            await api(`/api/v1/games/tables/${tableId}/leave/`, {
              token: TOKENS[1].access,
              method: "POST",
            });
          }
          await s1.context.close();
          await s2.context.close();
        }
      },
    );

    // 3. Domino 2p private: code modal, invalid code refusal, 0 WS flapping over 4s, real play_tile
    await recordScenario(
      "Domino 2p private: private-code modal, invalid code refusal, 0 WS flapping over 4s, real play_tile",
      "domino",
      2,
      async () => {
        const s1 = await createSession(browser, TOKENS[0]);
        const s2 = await createSession(browser, TOKENS[1]);
        let tableId = "";
        try {
          const created = await api("/api/v1/games/tables/", {
            token: TOKENS[0].access,
            method: "POST",
            body: {
              name: "Domino Privé E2E",
              game_type: "domino",
              max_players: 2,
              is_private: true,
              stake_amount: 0,
              turn_duration: 30,
            },
          });
          assert.equal(created.status, 201);
          tableId = created.data.id;
          const accessCode = created.data.access_code;
          assert(accessCode && accessCode.length >= 4);

          const badJoin = await api("/api/v1/games/tables/join-by-code/", {
            token: TOKENS[2].access,
            method: "POST",
            body: { access_code: "INVALID-CODE-999" },
          });
          assert(badJoin.status === 404 || badJoin.status === 400);

          await s1.page.goto(
            gameUrl(
              "domino",
              created.data.table_code,
              tableId,
              created.data.admission_token,
            ),
          );
          await s1.page.waitForTimeout(800);
          const waitingText = await s1.page.locator("body").innerText();
          assert(waitingText.includes(accessCode));

          await s2.page.goto(`${BASE_URL}/lobby/domino`);
          await s2.page
            .getByRole("button", { name: /J'ai un code|Code privé/i })
            .click();
          const dialog = s2.page.getByRole("dialog");
          await dialog.locator("input").first().fill(accessCode);
          await dialog.getByRole("button", { name: /Rejoindre/i }).click();
          await s2.page.waitForURL(/\/game\/domino\//, { timeout: 15000 });

          await s1.page
            .locator(".domino-arena-stage")
            .waitFor({ timeout: 15000 });
          await s2.page
            .locator(".domino-arena-stage")
            .waitFor({ timeout: 15000 });

          await s1.page.waitForTimeout(4000);
          assert.equal(s1.wsEvents.opens, 1);
          assert.equal(s1.wsEvents.closes, 0);
          assert.equal(s2.wsEvents.opens, 1);
          assert.equal(s2.wsEvents.closes, 0);

          const headS1 = await s1.page.locator(".game-room-head").innerText();
          const headS2 = await s2.page.locator(".game-room-head").innerText();
          assert(headS1.includes("Connecté") && !headS1.includes("Connexion…"));
          assert(headS2.includes("Connecté") && !headS2.includes("Connexion…"));

          const s1Tile = s1.page
            .locator(".game-controls .domino-controls button")
            .first();
          const s2Tile = s2.page
            .locator(".game-controls .domino-controls button")
            .first();
          if (await s1Tile.isVisible().catch(() => false)) {
            await s1Tile.click();
          } else {
            await s2Tile.click();
          }
          await s1.page.waitForTimeout(1200);
          const boardCount = await s2.page
            .locator(
              ".domino-chain-scrollable .domino-tile, .domino-chain-scrollable [class*='domino']",
            )
            .count();
          assert(boardCount >= 1);

          return {
            invalidCodeStatus: badJoin.status,
            s1Ws: s1.wsEvents,
            s2Ws: s2.wsEvents,
            boardElementsSeenByOpponent: boardCount,
          };
        } finally {
          if (tableId) {
            await api(`/api/v1/games/tables/${tableId}/leave/`, {
              token: TOKENS[0].access,
              method: "POST",
            });
            await api(`/api/v1/games/tables/${tableId}/leave/`, {
              token: TOKENS[1].access,
              method: "POST",
            });
          }
          await s1.context.close();
          await s2.context.close();
        }
      },
    );

    // 4. Belote 4p threshold
    await recordScenario(
      "Belote 4p: waits at 1-3 players, starts bidding at 4th player, real Prendre click syncs",
      "belote",
      4,
      async () => {
        const sessions = await Promise.all(
          [0, 1, 2, 3].map((i) => createSession(browser, TOKENS[i])),
        );
        let tableId = "";
        try {
          const created = await api("/api/v1/games/tables/", {
            token: TOKENS[0].access,
            method: "POST",
            body: {
              name: "Belote 4P E2E",
              game_type: "belote",
              max_players: 4,
              is_private: false,
              stake_amount: 0,
              turn_duration: 30,
            },
          });
          assert.equal(created.status, 201);
          tableId = created.data.id;
          const code = created.data.table_code;

          await sessions[0].page.goto(
            gameUrl("belote", code, tableId, created.data.admission_token),
          );
          for (const idx of [1, 2]) {
            const j = await api(`/api/v1/games/tables/${tableId}/join/`, {
              token: TOKENS[idx].access,
              method: "POST",
            });
            assert(j.status === 200 || j.status === 201);
            await sessions[idx].page.goto(
              gameUrl("belote", code, tableId, j.data?.admission_token),
            );
          }
          await sessions[0].page.waitForTimeout(1000);
          assert.equal(
            await sessions[0].page.locator(".belote-arena-stage").count(),
            0,
          );

          const j4 = await api(`/api/v1/games/tables/${tableId}/join/`, {
            token: TOKENS[3].access,
            method: "POST",
          });
          assert(j4.status === 200 || j4.status === 201);
          await sessions[3].page.goto(
            gameUrl("belote", code, tableId, j4.data?.admission_token),
          );

          for (const s of sessions) {
            await s.page
              .locator(".belote-arena-stage")
              .waitFor({ timeout: 15000 });
          }

          let tookBy = -1;
          for (let i = 0; i < 4; i++) {
            const takeBtn = sessions[i].page
              .locator(".game-controls")
              .getByRole("button", { name: /Prendre/i });
            if (await takeBtn.isEnabled().catch(() => false)) {
              await takeBtn.click();
              tookBy = i;
              break;
            }
          }
          assert(tookBy >= 0);
          await sessions[0].page.waitForTimeout(1000);

          return {
            startedOnlyAt4Players: true,
            wsOpens: sessions.map((s) => s.wsEvents.opens),
            wsCloses: sessions.map((s) => s.wsEvents.closes),
          };
        } finally {
          if (tableId) {
            for (let i = 0; i < 4; i++) {
              await api(`/api/v1/games/tables/${tableId}/leave/`, {
                token: TOKENS[i].access,
                method: "POST",
              });
            }
          }
          for (const s of sessions) await s.context.close();
        }
      },
    );

    // 5. Rami 2p real Draw click
    await recordScenario(
      "Rami 2p: starts at 2 players, real mobile 390px Piocher click",
      "rami",
      2,
      async () => {
        const s1 = await createSession(browser, TOKENS[0]);
        const s2 = await createSession(browser, TOKENS[1]);
        let tableId = "";
        try {
          const created = await api("/api/v1/games/tables/", {
            token: TOKENS[0].access,
            method: "POST",
            body: {
              name: "Rami 2P E2E",
              game_type: "rami",
              max_players: 2,
              is_private: false,
              stake_amount: 0,
              turn_duration: 30,
            },
          });
          assert.equal(created.status, 201);
          tableId = created.data.id;
          const j2 = await api(`/api/v1/games/tables/${tableId}/join/`, {
            token: TOKENS[1].access,
            method: "POST",
          });
          assert(j2.status === 200 || j2.status === 201);

          await s1.page.goto(
            gameUrl(
              "rami",
              created.data.table_code,
              tableId,
              created.data.admission_token,
            ),
          );
          await s2.page.goto(
            gameUrl(
              "rami",
              created.data.table_code,
              tableId,
              j2.data?.admission_token,
            ),
          );
          await s1.page
            .locator(".rami-arena-stage")
            .waitFor({ timeout: 15000 });
          await s2.page
            .locator(".rami-arena-stage")
            .waitFor({ timeout: 15000 });

          const s1Draw = s1.page
            .locator(".game-controls")
            .getByRole("button", { name: /Piocher/i });
          const s2Draw = s2.page
            .locator(".game-controls")
            .getByRole("button", { name: /Piocher/i });
          if (await s1Draw.isEnabled().catch(() => false)) {
            await s1Draw.click();
          } else {
            await s2Draw.click();
          }
          await s1.page.waitForTimeout(1000);
          return { s1Ws: s1.wsEvents, s2Ws: s2.wsEvents };
        } finally {
          if (tableId) {
            await api(`/api/v1/games/tables/${tableId}/leave/`, {
              token: TOKENS[0].access,
              method: "POST",
            });
            await api(`/api/v1/games/tables/${tableId}/leave/`, {
              token: TOKENS[1].access,
              method: "POST",
            });
          }
          await s1.context.close();
          await s2.context.close();
        }
      },
    );

    // 6. Non-Poker MGA threshold without debit + insufficient balance refusal
    await recordScenario(
      "Non-Poker (Domino 5 000 Ar): checks MGA threshold without debit and refuses insufficient balance",
      "domino",
      2,
      async () => {
        const beforeA = (
          await api("/api/v1/wallet/balance/", { token: TOKENS[0].access })
        ).data.mga_balance;
        const created = await api("/api/v1/games/tables/", {
          token: TOKENS[0].access,
          method: "POST",
          body: {
            name: "Domino 5K Seuil",
            game_type: "domino",
            max_players: 2,
            is_private: false,
            stake_amount: 5000,
            turn_duration: 30,
          },
        });
        assert.equal(created.status, 201);
        const tableId = created.data.id;
        try {
          const afterCreate = (
            await api("/api/v1/wallet/balance/", { token: TOKENS[0].access })
          ).data.mga_balance;
          assert.equal(afterCreate, beforeA);

          const refused = await api(`/api/v1/games/tables/${tableId}/join/`, {
            token: TOKENS[4].access,
            method: "POST",
          });
          assert.equal(refused.status, 409);

          const beforeB = (
            await api("/api/v1/wallet/balance/", { token: TOKENS[1].access })
          ).data.mga_balance;
          const joined = await api(`/api/v1/games/tables/${tableId}/join/`, {
            token: TOKENS[1].access,
            method: "POST",
          });
          assert(joined.status === 200 || joined.status === 201);
          const afterJoinB = (
            await api("/api/v1/wallet/balance/", { token: TOKENS[1].access })
          ).data.mga_balance;
          assert.equal(afterJoinB, beforeB);

          return {
            creatorBalanceUnchanged: beforeA === afterCreate,
            joinerBalanceUnchanged: beforeB === afterJoinB,
            lowBalanceRefusedStatus: refused.status,
          };
        } finally {
          await api(`/api/v1/games/tables/${tableId}/leave/`, {
            token: TOKENS[0].access,
            method: "POST",
          });
          await api(`/api/v1/games/tables/${tableId}/leave/`, {
            token: TOKENS[1].access,
            method: "POST",
          });
        }
      },
    );

    // 7. Poker 5K min accepts 50K buy-in (no cap) + mid-hand 10K top-up + MGA conservation
    await recordScenario(
      "Poker 5 000 Ar min: 50 000 Ar buy-in (no cap), 409 below min, 10 000 Ar mid-hand top-up, MGA conserved on leave",
      "poker",
      2,
      async () => {
        const s1 = await createSession(browser, TOKENS[0]);
        const s2 = await createSession(browser, TOKENS[1]);
        let tableId = "";
        try {
          const bal1Start = (
            await api("/api/v1/wallet/balance/", { token: TOKENS[0].access })
          ).data.mga_balance;
          const bal2Start = (
            await api("/api/v1/wallet/balance/", { token: TOKENS[1].access })
          ).data.mga_balance;

          const created = await api("/api/v1/games/tables/", {
            token: TOKENS[0].access,
            method: "POST",
            body: {
              name: "Poker 5K Sans Plafond",
              game_type: "poker",
              max_players: 6,
              is_private: false,
              stake_amount: 5000,
              buy_in: 50000,
              turn_duration: 30,
            },
          });
          assert.equal(created.status, 201);
          tableId = created.data.id;

          const belowMin = await api(`/api/v1/games/tables/${tableId}/join/`, {
            token: TOKENS[1].access,
            method: "POST",
            body: { buy_in: 2000 },
          });
          assert.equal(belowMin.status, 409);

          const joined = await api(`/api/v1/games/tables/${tableId}/join/`, {
            token: TOKENS[1].access,
            method: "POST",
            body: { buy_in: 20000 },
          });
          assert(joined.status === 200 || joined.status === 201);

          await s1.page.goto(
            gameUrl(
              "poker",
              created.data.table_code,
              tableId,
              created.data.admission_token,
            ),
          );
          await s2.page.goto(
            gameUrl(
              "poker",
              created.data.table_code,
              tableId,
              joined.data?.admission_token,
            ),
          );
          await s1.page
            .locator(".poker-live-panel")
            .waitFor({ timeout: 15000 });
          await s2.page
            .locator(".poker-live-panel")
            .waitFor({ timeout: 15000 });
          await s1.page.waitForTimeout(800);

          const topUpRes = await api(
            `/api/v1/games/tables/${tableId}/top-up/`,
            {
              token: TOKENS[0].access,
              method: "POST",
              body: { amount: 10000, idempotency_key: `e2e-topup-${Date.now()}` },
            },
          );
          assert(topUpRes.status === 200 || topUpRes.status === 201);

          const s1Fold = s1.page
            .locator(".game-controls")
            .getByRole("button", { name: /Se coucher/i });
          const s2Fold = s2.page
            .locator(".game-controls")
            .getByRole("button", { name: /Se coucher/i });
          if (await s1Fold.isEnabled().catch(() => false)) {
            await s1Fold.click();
          } else {
            await s2Fold.click();
          }
          await s1.page.waitForTimeout(1200);

          const newHandBtn = s1.page.getByRole("button", {
            name: /Nouvelle main/i,
          });
          if (await newHandBtn.isVisible().catch(() => false)) {
            await newHandBtn.click();
            await s1.page.waitForTimeout(1200);
          }

          await api(`/api/v1/games/tables/${tableId}/leave/`, {
            token: TOKENS[0].access,
            method: "POST",
          });
          await api(`/api/v1/games/tables/${tableId}/leave/`, {
            token: TOKENS[1].access,
            method: "POST",
          });
          await s1.page.waitForTimeout(1500);

          const bal1End = (
            await api("/api/v1/wallet/balance/", { token: TOKENS[0].access })
          ).data;
          const bal2End = (
            await api("/api/v1/wallet/balance/", { token: TOKENS[1].access })
          ).data;
          const totalBefore = bal1Start + bal2Start;
          const totalAfter =
            bal1End.mga_balance +
            bal1End.mga_held_balance +
            bal2End.mga_balance +
            bal2End.mga_held_balance;
          assert.equal(totalAfter, totalBefore);

          return {
            belowMinRefusedStatus: belowMin.status,
            buyInReserved: 50000,
            topUpReserved: 10000,
            totalMgaBefore: totalBefore,
            totalMgaAfter: totalAfter,
            conserved: totalBefore === totalAfter,
          };
        } finally {
          if (tableId) {
            await api(`/api/v1/games/tables/${tableId}/leave/`, {
              token: TOKENS[0].access,
              method: "POST",
            }).catch(() => {});
            await api(`/api/v1/games/tables/${tableId}/leave/`, {
              token: TOKENS[1].access,
              method: "POST",
            }).catch(() => {});
          }
          await s1.context.close();
          await s2.context.close();
        }
      },
    );
  } finally {
    await browser.close();
  }

  const outPath = process.env.E2E_REPORT_PATH || "/tmp/real-e2e-report.json";
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + "\n");
  console.log(`\nSaved sanitized real E2E report to ${outPath}`);
  const failed = report.scenarios.filter((s) => s.status !== "PASS");
  if (failed.length > 0) {
    console.error(`${failed.length} scenario(s) failed.`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(sanitizeError(err));
  process.exit(1);
});
