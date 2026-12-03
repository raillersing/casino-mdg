# Audit & Correctifs — Ergonomie Mobile et Fiabilité Multijoueur (2026-11-29)

- **Point de départ** : commit `4a2a37aa15e707e14d3f71e1796301048b262552` (`master`)
- **Branche de travail** : `fix/ux-ergonomics-multiplayer-2026-11-29`
- **Objectif** : corriger les problèmes d’ergonomie mobile et de fiabilité multijoueur relevés lors de l’audit précédent, sans modifier les règles métier convenues ni fusionner/déployer sans validation.

---

## 1. Constats vérifiés sur la version courante (reproduits vs déjà conformes)

| Constat de l’audit précédent | État vérifié avant correction | Cause racine identifiée |
| --- | --- | --- |
| Bouton Ludo « Lancer le Dé » recouvert par la navigation inférieure sur mobile | **Reproduit** | Dans `frontend/src/styles/index.css` (l. 7779), `.device-mobile .bottom-nav { display: flex !important; }` surchargeait `.bottom-nav.hidden { display: none !important; }` (l. 5615) à spécificité égale, maintenant la barre (`z-index: 80`) au-dessus de `.game-controls` (`z-index: 45`). |
| Clé technique brute `game.rollDice` affichée à l’utilisateur | **Reproduit** (et 9 autres clés absentes) | Clés manquantes dans `fr/translation.json` et `mg/translation.json` (`nav.myGames`, `game.rollDice`, `game.choosePawn`, `game.waitingOpponent`, `game.noTiles`, `game.drawTile`, `game.passDomino`, `game.backLobby`, `discovery.quickShortcuts`, `discovery.createCustom`) + chaîne littérale `0027` dans 2 traductions MG. |
| Ouvertures/fermetures WebSocket répétées sur Domino et faux statut « Connexion… » | **Reproduit** | Dans `GamePage.tsx`, `admissionToken` figurait dans les dépendances du `useEffect` de résolution de table qui rappelait `joinTable(...)` même avec un billet déjà valide ; chaque nouveau JWT (`iat`/`exp` différent) recréait la connexion WebSocket en boucle, et un `useEffect` séparé écrasait `connectionState` à `"connecting"`. |
| Portefeuille visiteur affichant « 0 Ar » et « Disponible immédiatement » sans solde chargé | **Reproduit** | `WalletPage.tsx` initialisait les états MGA/SIM à `0` et les affichait tels quels avant authentification, pendant le chargement ou en cas d’erreur API. |
| Salon affichant simultanément une erreur et « 0 tables » | **Reproduit** | `LobbyPage.tsx` utilisait `tables.length` (`0`) dans les compteurs et le résumé d’en-tête même avant le premier chargement réussi ou en cas d’échec réseau. |
| Débordement horizontal du portefeuille (~519 px à 390 px) | **Reproduit** | `.wallet-layout > section` n’avait pas `min-width: 0` (permettant à `.wallet-tabs` avec `white-space: nowrap` d’élargir la grille), et `.topbar` débordait de 6 px entre 381 px et 430 px (seuil compact limité à `max-width: 380px`). |
| Lien « conditions du club » (`/terms`) vers une page 404 | **Reproduit** | Aucune route `/terms` n’existait dans `App.tsx`, et aucun texte juridique validé n’existe dans le dépôt. |
| Catalogue et salons denses avec actions concurrentes sur mobile | **Reproduit** | Sur `GamesPage.tsx`, un second bouton doré (`button-gold`) concurrençait la carte principale en grille `1fr 1fr`. |
| Règles métier Lot 6 (capacités serveur, seuil MGA non-poker sans débit, Poker sans plafond + recharge entre mains) | **Déjà conforme côté backend/moteur** | Vérifié par tests unitaires backend et par exécution réelle isolée multi-sessions (PostgreSQL + Redis + Django + moteur Go). |

---

## 2. Corrections réalisées par lot

### Lot 1 — Commandes de jeu mobiles et traductions
- **`frontend/src/components/ui/Layout.tsx`** : ajout de `.is-game-page` sur `.main-shell` et suppression conditionnelle de `<nav className="bottom-nav">` sur `/game/*`.
- **`frontend/src/styles/index.css`** : correction de la cascade (`.device-mobile .bottom-nav:not(.hidden)` + `.bottom-nav.hidden { display: none !important; }` + marge inférieure safe-area sur `.main-shell.is-game-page .content`).
- **`frontend/src/styles/gameplay-ux-v2.css`** : `padding-bottom` avec `env(safe-area-inset-bottom)`, `scroll-padding-bottom`, relâchement du collage bas en paysage / grand texte (`@media (max-height: 520px)`), séparation visuelle `.controls-primary-group` / `.controls-secondary-strip`.
- **`frontend/src/components/game/GameSpecificControls.tsx`** et **`frontend/src/pages/GamePage.tsx`** : suppression des boutons Ludo dupliqués dans `.ludo-arena-quick-actions`, réduction des commandes Domino aux tuiles réellement jouables (ou Piocher/Passer), séparation des actions principales et secondaires au Rami, correction de la coquille `Coulloir` → `Couloir` et de l’imbrication invalide `<p>` autour de `<NetworkQualityBadge />`.
- **`frontend/src/locales/fr/translation.json`** & **`frontend/src/locales/mg/translation.json`** : ajout des 10 clés manquantes (0 clé manquante détectée dans `frontend/src/`) et correction des apostrophes corrompues `0027` en malagasy (`nav.myGames` traduit en `Latabatro` en malagasy pour rester distinct de `Lalao`).

### Lot 2 — Connexion WebSocket et présence multijoueur
- **`frontend/src/hooks/useWebSocket.ts`** : ajout de `connectionKey` pour ancrer le cycle de vie du socket sur la table active, stockage du jeton courant dans des refs (un renouvellement de jeton ne démonte plus une connexion ouverte), garde sur `handleOnline` pour éviter les doubles connexions.
- **`frontend/src/pages/GamePage.tsx`** : ajout de `isAdmissionValidForTable`, retrait d’`admissionToken` des dépendances du `useEffect` de résolution de table, conservation d’un billet d’admission déjà valide, suppression du `useEffect` qui forçait `connectionState` à `"connecting"`, et utilisation de `sequenceRef.current` pour le heartbeat.

### Lot 3 — Informations fiables (Portefeuille et Salons)
- **`frontend/src/pages/WalletPage.tsx`** : séparation explicite de 5 états distincts (`visiteur non connecté`, `chargement initial`, `erreur + bouton Réessayer` avec avertissement si des données antérieures peuvent être périmées, `solde confirmé à 0 Ar`, `solde confirmé positif`) pour MGA, SIM, l’historique et les demandes Mobile Money, plus un encadré clair sur les conditions de dépôt/retrait.
- **`frontend/src/pages/LobbyPage.tsx`** : ajout de `hasLoadedTables` et `tablesStale` pour ne jamais afficher `0 tables` ni `0 table(s) ouverte(s)` pendant un chargement initial ou un échec API, masquage des compteurs filtres à `0` non confirmés, et bannière `.lobby-stale-banner` avec bouton « Réessayer » en cas d’échec de rafraîchissement en arrière-plan.

### Lot 4 — Connexion, code privé et conditions (`/terms`)
- **`frontend/src/pages/TermsPage.tsx`** & **`frontend/src/App.tsx`** : ajout de la route `/terms` affichant en français et en malagasy un avis honnête indiquant que la version officielle validée des conditions du club n’est pas encore publiée (sans inventer de clauses juridiques), avec liens vers `/support`, `/auth` et `/`.
- **`frontend/src/pages/AuthPage.tsx`** : validation `safeNext`, bannière contextuelle expliquant pourquoi la connexion est demandée pour le jeu et l’action choisis, et messages exploitables si un canal d’authentification (SMS ou e-mail) est indisponible.
- **`frontend/src/pages/LobbyPage.tsx`** : conservation du jeu et de l’action dans `?next=...` lors des redirections vers `/auth` (« Rejoindre par Code », « Créer une table », « Table personnalisée », tournois, repli invité).

### Lot 5 — Mise en page mobile et hiérarchie visuelle
- **`frontend/src/styles/ux-journeys-v3.css`** : correction complète du débordement horizontal du portefeuille (`.wallet-layout > * { min-width: 0 }`, défilement horizontal confiné sur `.wallet-tabs`, cartes/filtres/bannières adaptatifs), compactage de `.topbar` dès `max-width: 430px` (suppression du débordement de 6 px à 390 px), et style secondaire `.discovery-secondary-actions`.
- **`frontend/src/pages/GamesPage.tsx`** : remplacement du bouton secondaire doré concurrent par des actions secondaires discrètes (`button-secondary button-small`) tout en conservant l’accès direct en ligne et l’entraînement IA.

---

## 3. Résultats des vérifications (par niveau de preuve)

### A. Qualité statique et tests unitaires
- **Prettier (`frontend`)** : conforme sur tous les fichiers modifiés.
- **ESLint (`cd frontend && npm run lint`)** : **PASS** (0 erreur, 0 avertissement).
- **Vitest (`cd frontend && npm run test`)** : **PASS** (10 fichiers, **36/36** tests).
- **Build production (`cd frontend && npm run build`)** : **PASS** (`tsc && vite build`, bundle `dist/` généré).
- **Backend pytest (`cd backend && .venv/bin/pytest apps/games/ apps/wallet/ apps/accounts/ -q`)** :
  - **128 passés** (+ 10 sous-tests passés) — dont **39/39** (+ 10 sous-tests) sur `test_finance.py`, `test_tables.py` et `test_five_game_acceptance_contracts.py`.
  - **1 échec préexistant non lié à nos modifications** : `apps/accounts/test_auth.py::OTPFlowTests::test_otp_requests_are_limited_per_ip` (aucun fournisseur SMS configuré dans l’environnement local, les requêtes retournent 503 avant d’atteindre le seuil 429).
- **Moteur Go (`go test -count=1 ./...` dans `golang:1.26.11-alpine`)** : **PASS** sur les 7 packages contenant des tests (`belote`, `ludo`, `poker`, `rami`, `room`, `state`, `websocket`). *(Note : l’image Alpine musl n’embarque pas le détecteur `-race` glibc par défaut ; seuls les tests standards sans `-race` ont été exécutés.)*

### B. Tests navigateur avec APIs / WebSocket simulés (Playwright)
- **Suite complète sur build de production (`vite preview`)** : **72/72 PASS** en 2,6 min :
  - 58/58 tests existants (accessibilité, découverte, parcours cœur, navigation v2/v3, multijoueur simulé).
  - 14/14 nouveaux tests dans `frontend/tests/e2e/ux-ergonomics-audit-fixes.spec.ts` couvrant :
    - Clics réels (sans `force: true`) sur Ludo à 320, 360, 390 et 430 px + absence de `.bottom-nav` et de clés brutes.
    - Clics réels sur les commandes mobiles de Belote, Rami et Poker à 360 px.
    - Stabilité WebSocket Domino (1 seul socket, pas de battement, statut « Connecté », commandes jouables propres).
    - 5 états du Portefeuille (visiteur, chargement, erreur + Réessayer, 0 Ar confirmé, solde positif confirmé).
    - État d’erreur du Salon sans affichage de « 0 tables » et reprise sur Réessayer.
    - Page `/terms` sans 404, contexte sur `/auth` et conservation de l’intention code privé.
    - Zéro débordement horizontal (`scrollWidth <= clientWidth`) sur Portefeuille et Catalogue à 320, 360, 390, 430 px et paysage 667×375 px.

### C. Tests navigateur multi-sessions sur pile réelle isolée (zéro mock)
Exécutés contre un environnement Docker éphémère entièrement détruit en fin de test (PostgreSQL 15 + Redis 7 + Django + moteur Go compilé depuis la branche courante + build de production `frontend/dist` via proxy HTTP/WS, comptes et MGA de test isolés) :

| Scénario réel multi-sessions | Résultat | Observations clés |
| --- | --- | --- |
| Capacités serveur (`GET /api/v1/games/table-capabilities/`) | **PASS** | 5 jeux retournés (`belote`, `poker`, `ludo`, `domino`, `rami`) avec formats serveur. |
| **Ludo 2 joueurs public** (2 sessions mobiles 390 px) | **PASS** | 0 `.bottom-nav`, 0 clé brute, clic réel « Lancer le dé », **1 seul WebSocket ouvert / 0 fermé** sur S1, reconnexion propre après `reload` sur S2, refus 409 d’un 3e joueur (table pleine). |
| **Domino 2 joueurs privé** (2 sessions mobiles 390 px) | **PASS** | Code privé affiché en salle d’attente, rejet 400 sur code invalide, entrée via modale « J’ai un code », **0 battement WebSocket sur 4 s** (`opens=1, closes=0` sur S1 et S2), statut « Connecté », pose de tuile synchronisée chez l’adversaire. |
| **Belote 4 joueurs public** (4 sessions mobiles 390 px) | **PASS** | Reste en salle d’attente à 1, 2 et 3 joueurs, démarre uniquement au 4e joueur, clic réel « Prendre », **4 WebSockets uniques stables** (`opens=[1,1,1,1]`, `closes=[0,0,0,0]`). |
| **Rami 2 joueurs public** (2 sessions mobiles 390 px) | **PASS** | Démarre à 2 joueurs, clic réel « Piocher », WebSockets stables (`opens=1, closes=0`). |
| **Lot 6 — Domino 5 000 Ar (non-poker)** | **PASS** | Seuil MGA vérifié sans débiter le créateur ni le second joueur ; joueur à 2 000 Ar refusé (`409`). |
| **Lot 6 — Poker min 5 000 Ar / tapis 50 000 Ar + recharge 10 000 Ar** | **PASS** | Entrée à 50 000 Ar acceptée sans plafond de table, entrée à 2 000 Ar refusée (`409`), recharge de 10 000 Ar réservée en cours de main, fin de main et sortie de table avec **conservation exacte des MGA** (`200 000 → 200 000`). |

### D. Ce qui n’est PAS validé par ces tests (limites explicites)
- **Parties complètes jusqu’au score final** : les tests réels ont validé le démarrage, les premiers tours/mains, la synchronisation, la recharge et la sortie propre ; ils n’ont pas joué une partie entière jusqu’à la victoire finale sur chaque jeu.
- **Flux Mobile Money réels (MVola / Orange Money / Airtel Money)** : aucun argent réel ni prestataire de paiement réel n’a été sollicité.
- **Téléphones physiques et réseaux cellulaires réels (3G/4G instables)** : vérifiés uniquement sur Chromium émulé mobile.
- **Tests utilisateurs humains** : aucun test d’utilisabilité avec de vrais joueurs n’a encore été conduit.

---

## 4. Protocole court d’observation utilisateur réel (recommandé)

Avant la mise en production finale, conduire 3 à 5 sessions de 10 minutes sur **vrais smartphones** (Android entrée de gamme + iPhone, en 4G) avec des joueurs néophytes :
1. **Découverte & connexion (2 min)** : demander au joueur de choisir un jeu (ex. Ludo ou Domino) et de rejoindre une table privée par code. Observer s’il comprend pourquoi la connexion est demandée et s’il retrouve le code facilement.
2. **Lisibilité du portefeuille (2 min)** : ouvrir `/wallet` connecté puis déconnecté. Vérifier que le joueur distingue sans confusion les jetons SIM, le solde MGA réel, et les conditions de dépôt/retrait.
3. **Commandes de jeu en main (4 min)** : jouer 2–3 tours réels en portrait puis en paysage (Ludo + Domino ou Belote). Observer si le pouce atteint les actions principales sans accrochage avec les gestes système (barre d’accueil iOS/Android) et si les messages de tour sont compris en français et en malagasy.
4. **Incident réseau (2 min)** : activer le mode avion 5 secondes puis revenir en ligne. Vérifier que le joueur comprend le statut de reconnexion et reprend son tour sans recharger manuellement.

---

## 5. Décisions / contenus restant à valider par un humain

- **Texte juridique officiel pour `/terms`** : la page `/terms` ne retourne plus 404, mais affiche explicitement qu’elle attend la publication des Conditions Générales d’Utilisation validées par le responsable légal du club.
- **Validation des traductions malagasy ajoutées** : relecture humaine conseillée des 10 libellés ajoutés (notamment `Latabatro` pour « Mes parties » et les textes de la page `/terms`).
- **Fusion et déploiement** : cette branche (`fix/ux-ergonomics-multiplayer-2026-11-29`) n’a pas été fusionnée dans `master` ni déployée.

---

## 6. Suivi — Corrections des écarts révélés par l’audit indépendant (2026-11-30)

- **Commit audité** : `875f84ac025fa1d30c4cfdbfc16c484ef57410be`
- **Commit des correctifs code/tests/harnais** : `4eda01fe95e075535966a3d5478d84ea1b435e70` (branche `fix/ux-ergonomics-multiplayer-2026-11-29`)

### 6.1 Constats vérifiés sur `875f84a`

| Priorité / Écart audité | Statut vérifié sur `875f84a` | Cause racine constatée |
| --- | --- | --- |
| **P1 — Concurrence requêtes portefeuille** (filtre MGA retardé écrasant SIM, session A retardée écrasant session B, closure `isStale`) | **Reproduit** | `WalletPage.tsx` n’annulait ni ne versionnait ses requêtes (`fetch` sans `AbortSignal` ni identifiant de requête), ne réinitialisait pas les données lors d’un changement de session, et capturait `balance` initial (`null`) dans `setIsStale((prev) => prev || balance !== null)` via `eslint-disable-line`. |
| **P2 — Présentation honnête du mode paiement** | **Reproduit** | `backend/apps/payments/views.py` impose `sandbox = True` (HTTP 503 sinon) sans exposer d’endpoint de capacités, tandis que `WalletPage.tsx`, `DepositModal.tsx` et `WithdrawalModal.tsx` affichaient « Mobile Money Réel », « Dépôt instantané » et « Push USSD envoyé ». |
| **P3 — Liste de tables périmée après liste vide** | **Reproduit** | `LobbyPage.tsx` conditionnait `.lobby-stale-banner` à `shown.length > 0`, laissait afficher `0 tables` dans l’en-tête lorsque `tablesStale` était actif, et n’indiquait pas l’état périmé dans `LobbyEmptyState.tsx` lors d’un échec d’actualisation en arrière-plan. |
| **P4 — Perte de contexte `next` via `/terms`** | **Reproduit** | `AuthPage.tsx` liait vers `/terms` sans `?next=...` et `TermsPage.tsx` renvoyait vers `/auth` sans propager `next`. |
| **P5 — Textes ajoutés restés en français en malagasy** | **Reproduit** | Les nouveaux messages de `WalletPage.tsx`, `AuthPage.tsx` (`describeNextAction`, canaux indisponibles), `DepositModal.tsx` et `WithdrawalModal.tsx` étaient codés en dur en français dans le JSX. |
| **P6 — Faux succès invité lors d’une erreur API (503)** | **Reproduit** | Le bloc `catch` de `createGuestToken()` dans `AuthPage.tsx` appelait `setGuestMode("Invité", 10000); setStep("done"); navigate(safeNext);`, redirigeant même vers un parcours multijoueur protégé sans jeton serveur. |
| **Test combiné Belote/Rami/Poker expiré sur « Piocher »** | **Non reproduit comme bug d’interface** (cause identifiée : timeout test 30 s sous charge CPU) | Le test enchaînait 3 `page.goto` complets dans un même test (budget 30 s par défaut) ; une fois séparé en 3 tests indépendants (Belote, Rami, Poker à 360 px, clics réels sans `force: true`), les 3 passent sur Vite dev et sur le build de production, et le clic réel « Piocher » passe aussi sur la pile réelle Go + Django. |

### 6.2 Correctifs et fichiers modifiés

- **Priorité 1 (concurrence portefeuille)** :
  - `frontend/src/services/wallet.ts` & `frontend/src/services/payments.ts` : ajout de `signal?: AbortSignal` sur les appels de lecture.
  - `frontend/src/pages/WalletPage.tsx` : ajout de `AbortController`, versionnage (`walletRequestIdRef`, `detailRequestIdRef`, `capRequestIdRef`), association stricte à `(accessToken, currencyFilter)`, purge immédiate lors d’un changement ou d’une fin de session, suivi de session confirmée via `confirmedSessionRef` (corrigeant définitivement `isStale`), blocage et fermeture des modales dépôt/retrait lorsque le solde est périmé, en erreur ou non confirmé.
- **Priorité 2 (mode paiement honnête)** :
  - `backend/apps/payments/views.py`, `backend/apps/payments/urls.py`, `backend/apps/payments/test_sandbox_gate.py` : nouvel endpoint public read-only `GET /api/v1/payments/capabilities/` attestant côté serveur `mode: "sandbox"`, `live_payments_enabled: false`, `sandbox_enabled: true`, `providers`, `min_amount: 1000`, `currency: "MGA"` (sans modifier ni contourner la barrière sandbox).
  - `frontend/src/pages/WalletPage.tsx`, `frontend/src/components/wallet/DepositModal.tsx`, `frontend/src/components/wallet/WithdrawalModal.tsx` : affichage aligné sur les capacités serveur (`sandbox` avec bannière explicite de simulation sans débit réel ni Push USSD réel ; `unavailable` ou échec réseau des capacités avec désactivation par sécurité + « Réessayer » ; `live` uniquement si attesté par le serveur).
- **Priorité 3 (liste de tables périmée)** :
  - `frontend/src/pages/LobbyPage.tsx` & `frontend/src/components/game/LobbyEmptyState.tsx` : affichage de `.lobby-stale-banner` + bouton « Réessayer » même après une liste vide, suppression de l’affichage actuel « 0 tables » / « Aucune table disponible pour le moment » lorsqu’une actualisation échoue (`stale={tablesStale}`), distinction propre entre échec initial et données périmées, rétablissement complet au retour du service.
- **Priorité 4 (aller-retour `/auth` ↔ `/terms`)** :
  - `frontend/src/utils/navigation.ts` & `frontend/src/utils/navigation.test.ts` : validation sûre `sanitizeNextPath` (chemins internes uniquement, rejet des URL externes/relatives `//`, `https://`, `javascript:`), helpers `buildAuthPath`, `buildTermsPath`, `requiresServerSession`.
  - `frontend/src/pages/AuthPage.tsx` & `frontend/src/pages/TermsPage.tsx` : conservation sécurisée de `?next=...` dans les deux sens (code privé, création, matchmaking, portefeuille) sans inventer de texte juridique.
- **Priorité 5 (français et malagasy)** :
  - `frontend/src/locales/fr/translation.json` & `frontend/src/locales/mg/translation.json` : ajout des clés `wallet.*` (92 clés) et `authUi.*` (31 clés) couvrant portefeuille, paiements sandbox/indisponible/live, erreurs, états périmés, messages contextuels de connexion et gestion d’échec invité.
  - **Traductions malagasy ajoutées nécessitant une relecture humaine (non encore relues par un locuteur natif)** : l’ensemble des nouvelles clés `wallet.pageLead` → `wallet.withdrawModalSubmitLive` et `authUi.contextCreateGame` → `authUi.guestLocalOnlyHint` dans `frontend/src/locales/mg/translation.json`, les libellés d’état périmé ajoutés dans `LobbyEmptyState.tsx` et `LobbyPage.tsx`, ainsi que `TermsPage.tsx`.
- **Priorité 6 (échec d’accès invité)** :
  - `frontend/src/pages/AuthPage.tsx` : en cas d’échec de `POST /api/v1/auth/guest/` (ex. 503), aucun basculement vers `setStep("done")` ni `setGuestMode` automatique ; affichage d’une alerte explicite avec conservation de `?next=...` et bouton « Réessayer l’accès invité » ; option explicite « Continuer en visiteur local (sans multijoueur) » proposée uniquement lorsque `requiresServerSession(safeNext)` est faux (`/` ou `/games`).
- **Harnais reproductible de recette réelle** :
  - `scripts/real-e2e/run_isolated_e2e.sh`, `scripts/real-e2e/prod_proxy.mjs`, `scripts/real-e2e/run_real_multiplayer_e2e.mjs` (secrets éphémères générés à l’exécution, nettoyage automatique `trap cleanup EXIT`, zéro secret/jeton/donnée personnelle dans le dépôt).
  - Résultats non sensibles archivés dans `docs/real-e2e-results-latest.json` (commit exact `4eda01fe95e075535966a3d5478d84ea1b435e70`).

### 6.3 Vérifications exécutées après corrections

| Catégorie | Commande / environnement | Résultat |
| --- | --- | --- |
| **CI locale — Formatage & lint backend** | `black --check`, `isort --check-only`, `flake8 --max-line-length=100` sur `backend/apps/payments/{views,urls,test_sandbox_gate}.py` | **PASS** (0 erreur) |
| **CI locale — Formatage & lint frontend** | `npx prettier --check "src/**/*.{ts,tsx,css}"` + `npm run lint` (`eslint --max-warnings 0`) | **PASS** (0 erreur, 0 avertissement) |
| **Build production frontend** | `cd frontend && npm run build` (`tsc && vite build`) | **PASS** (6,39 s) |
| **Tests unitaires frontend** | `cd frontend && npm run test` (Vitest) | **PASS** — 11 fichiers, **40/40** (dont 4 tests `navigation.test.ts`) |
| **Tests backend concernés** | `cd backend && .venv/bin/pytest apps/payments/ apps/games/test_finance.py apps/games/test_tables.py apps/games/test_five_game_acceptance_contracts.py -q` | **PASS** — **52 passés** (+ 10 sous-tests), dont **13/13** sur `apps/payments/` |
| **Playwright simulé — suite ciblée (Vite dev)** | `npx playwright test tests/e2e/ux-ergonomics-audit-fixes.spec.ts --workers=2` | **PASS** — **23/23** (dont Belote, Rami « Piocher », Poker en clics réels à 360 px et tous les tests P1 à P6) |
| **Playwright simulé — suite complète (build prod `vite preview`)** | `npx playwright test --workers=2 --timeout=60000` | **PASS** — **81/81** en 2,7 min (58 existants + 23 nouveaux) |
| **Playwright multi-sessions réel (zéro mock)** | `bash scripts/real-e2e/run_isolated_e2e.sh` sur commit exact `4eda01f` (PostgreSQL 15 + Redis 7 + Django + moteur Go + `frontend/dist`) | **PASS** — **7/7** scénarios archivés dans `docs/real-e2e-results-latest.json` (incluant `GET /api/v1/payments/capabilities/` réel + portefeuille sandbox + Ludo 2p + Domino 2p privé 0 battement WS sur 4 s + Belote 4p + Rami 2p + Domino 5 000 Ar sans débit + Poker 5K/50K/10K conservation MGA `200 000 → 200 000`) |
| **CI distante GitHub Actions** | Branche locale non poussée | **Non exécutée** (aucun push effectué conformément aux consignes) |

### 6.4 Limites restantes et blocages éventuels

- **Paiements Mobile Money réels** : volontairement désactivés côté backend (mode sandbox obligatoire) ; aucun paiement réel n’a été testé ni débloqué.
- **Appareils physiques & réseaux mobiles réels (3G/4G)** : non testés (tests effectués sous Chromium émulé).
- **Parties complètes jusqu’au score final** : les tests réels multi-sessions valident la création, l’accès public/privé, la stabilité WebSocket, les premiers coups synchronisés, la recharge Poker, le rechargement de page et la sortie avec conservation des fonds, mais ne jouent pas une partie entière jusqu’à la victoire finale sur chacun des 5 jeux.
- **Recette humaine & relecture linguistique** : les tests utilisateurs réels et la relecture humaine des nouvelles traductions malagasy restent à réaliser.
- **Texte juridique `/terms`** : toujours en attente du texte officiel validé par le responsable compétent.
- **Tests Go `-race`** : l’image `golang:1.26.11-alpine` (musl) utilisée pour les tests moteur Go n’active pas `-race` ; les tests Go ont été validés sans `-race` et aucune modification du moteur Go n’a été effectuée dans cette branche.

