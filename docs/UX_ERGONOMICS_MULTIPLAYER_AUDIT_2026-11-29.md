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
