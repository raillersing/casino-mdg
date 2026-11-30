import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Link,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import {
  ArrowLeft,
  ArrowUpRight,
  Bot,
  Compass,
  Eye,
  Lock,
  Plus,
  RotateCw,
  Search,
  Sparkles,
  Users,
  ShieldCheck,
  Loader2,
  Zap,
  Trophy,
  Timer,
  CheckCircle2,
  Sliders,
} from "lucide-react";
import {
  cancelMatch,
  createTable,
  getMatchmakingStatus,
  getTables,
  joinTable,
  startBotSimulation,
  queueMatch,
  sendMatchmakingHeartbeat,
  type CreateTablePayload,
  type GameTable,
  type MatchmakingTicket,
} from "@services/games";
import {
  getTournaments,
  registerTournament,
  type Tournament,
} from "@services/tournaments";
import { useGameStore } from "@stores/gameStore";
import { useTranslation } from "react-i18next";
import { trackEvent } from "@services/analytics";
import { createGuestToken } from "@services/auth";
import { BotCountSelector } from "@components/game/BotCountSelector";
import { CreateTableModal } from "@components/game/CreateTableModal";
import { JoinPrivateTableModal } from "@components/game/JoinPrivateTableModal";
import { PokerBuyInModal } from "@components/game/PokerBuyInModal";
import { GameLobbyEntryActions } from "@components/game/GameLobbyEntryActions";
import { TableAvailabilityCard } from "@components/game/TableAvailabilityCard";
import { LobbyEmptyState } from "@components/game/LobbyEmptyState";
import { QuickCreateTableSheet } from "@components/game/QuickCreateTableSheet";
import "../styles/game-lobby-v2.css";
import { LiveStatsTicker } from "@components/game/LiveStatsTicker";
import { useLiveStats } from "@hooks/useLiveStats";
import { GameActivitySummary } from "@components/game/GameActivitySummary";
import { UniquePlayerStats } from "@components/game/UniquePlayerStats";
import { haptics } from "@utils/haptics";
import { countActiveLobbyTables, selectLobbyTables } from "@utils/lobbyTables";

const GAME_SUITS: Record<
  string,
  { icon: string; color: string; label: string }
> = {
  poker: { icon: "♠", color: "#d3b06b", label: "Poker Texas Hold'em" },
  belote: { icon: "♥", color: "#ef4444", label: "Belote Malagasy" },
  rami: { icon: "♦", color: "#3b82f6", label: "Rami Malagasy" },
  ludo: { icon: "🎲", color: "#10b981", label: "Ludo Mada" },
  domino: { icon: "🁓", color: "#f59e0b", label: "Domino Double-Six" },
};

export function LobbyPage() {
  const { t, i18n } = useTranslation();
  const mg = i18n.language.startsWith("mg");
  const { gameType: urlGameType } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryFilter = searchParams.get("filter");

  const [filter, setFilter] = useState(urlGameType || queryFilter || "all");
  const isGameLobby = Boolean(
    urlGameType &&
    ["belote", "domino", "ludo", "rami", "poker"].includes(urlGameType),
  );
  const selectedGameMeta =
    isGameLobby && urlGameType ? GAME_SUITS[urlGameType] : null;
  const [stakeFilter, setStakeFilter] = useState("all");
  const [seatFilter, setSeatFilter] = useState<"all" | "available" | "mine">(
    "all",
  );
  const [query, setQuery] = useState("");
  const [tables, setTables] = useState<GameTable[]>([]);
  const [hasLoadedTables, setHasLoadedTables] = useState(false);
  const hasLoadedTablesRef = useRef(false);
  hasLoadedTablesRef.current = hasLoadedTables;
  const [tablesStale, setTablesStale] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tableLoadError, setTableLoadError] = useState("");
  const [joining, setJoining] = useState<string | null>(null);
  const [tableJoinError, setTableJoinError] = useState<{
    id: string;
    message: string;
  } | null>(null);
  const [pokerBuyInTable, setPokerBuyInTable] = useState<GameTable | null>(
    null,
  );
  useEffect(() => {
    const requested = searchParams.get("join");
    const table = tables.find((item) => item.id === requested);
    if (
      table &&
      table.game_type === "poker" &&
      Number(table.stake_amount) > 0
    ) {
      setPokerBuyInTable(table);
      const next = new URLSearchParams(searchParams);
      next.delete("join");
      setSearchParams(next, { replace: true });
    }
  }, [tables, searchParams, setSearchParams]);

  const accessToken = useGameStore((state) => state.accessToken);
  const user = useGameStore((state) => state.user);
  const navigate = useNavigate();

  // The URL is the source of truth for a dedicated game's matchmaking.
  const matchmakingGame = (
    urlGameType &&
    ["poker", "belote", "rami", "ludo", "domino"].includes(urlGameType)
      ? urlGameType
      : ["poker", "belote", "rami", "ludo", "domino"].includes(filter)
        ? filter
        : "belote"
  ) as "poker" | "belote" | "rami" | "ludo" | "domino";

  const [matchStatus, setMatchStatus] = useState<{
    human_online: number;
    estimated_wait_seconds: number | null;
    ticket: MatchmakingTicket | null;
  }>({ human_online: 0, estimated_wait_seconds: null, ticket: null });

  const [matchError, setMatchError] = useState("");
  const [queuePending, setQueuePending] = useState(false);
  const queueRequestInFlightRef = useRef(false);
  const matchmakingRevisionRef = useRef(0);
  const [availableMatchSizes, setAvailableMatchSizes] = useState<number[]>([]);
  const [matchSize, setMatchSize] = useState<number | undefined>(undefined);
  useEffect(() => {
    // The engine-backed table capabilities remain the only source of formats.
    const controller = new AbortController();
    setAvailableMatchSizes([]);
    setMatchSize(undefined);
    fetch("/api/v1/games/table-capabilities/", { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("CAPABILITIES_UNAVAILABLE");
        return response.json() as Promise<{
          games?: Record<string, { players: number[] }>;
        }>;
      })
      .then((payload) => {
        if (controller.signal.aborted) return;
        const choices = payload.games?.[matchmakingGame]?.players || [];
        setAvailableMatchSizes(choices);
        setMatchSize(choices.includes(2) ? 2 : choices[0]);
      })
      .catch(() => {
        if (!controller.signal.aborted) setAvailableMatchSizes([]);
      });
    return () => controller.abort();
  }, [matchmakingGame]);
  const [waitingSeconds, setWaitingSeconds] = useState(0);
  const queueSeenRef = useRef(false);
  const [showCreateTable, setShowCreateTable] = useState(false);
  const [showQuickCreate, setShowQuickCreate] = useState(false);
  // React StrictMode can replay effects; a URL action must be consumed once.
  const consumedIntentRef = useRef<string | null>(null);
  const [createTableGame, setCreateTableGame] = useState<
    "belote" | "domino" | "ludo" | "rami" | "poker"
  >("belote");
  const [quickCreating, setQuickCreating] = useState<string | null>(null);
  const [showJoinPrivate, setShowJoinPrivate] = useState(false);
  // The ticker and the per-game summary share a single React Query cache.
  const { data: activityData, isError: activityUnavailable } = useLiveStats();
  const liveStats = activityUnavailable ? null : activityData;
  const [startingSimulation, setStartingSimulation] = useState<string | null>(
    null,
  );

  const [lobbyBotCounts, setLobbyBotCounts] = useState<Record<string, number>>(
    () => {
      try {
        const saved = JSON.parse(
          localStorage.getItem("mdg-bot-counts") || "{}",
        );
        return {
          poker: saved.poker ?? 3,
          belote: saved.belote ?? 3,
          rami: saved.rami ?? 1,
          ludo: saved.ludo ?? 3,
          domino: saved.domino ?? 3,
          ...saved,
        };
      } catch {
        return { poker: 3, belote: 3, rami: 1, ludo: 3, domino: 3 };
      }
    },
  );

  const setLobbyBotCount = (gameId: string, value: number) => {
    setLobbyBotCounts((prev) => {
      const next = { ...prev, [gameId]: value };
      localStorage.setItem("mdg-bot-counts", JSON.stringify(next));
      return next;
    });
  };

  const [mobileTab, setMobileTab] = useState<
    "tables" | "quick" | "tournaments"
  >("tables");

  useEffect(() => {
    const selected = urlGameType || queryFilter || "all";
    setFilter(
      [
        "all",
        "belote",
        "domino",
        "ludo",
        "rami",
        "poker",
        "tournaments",
      ].includes(selected)
        ? selected
        : "all",
    );
    const action = searchParams.get("action");
    if (!action) consumedIntentRef.current = null;
    const intentKey = `${urlGameType || "all"}:${action || ""}`;
    if (action && consumedIntentRef.current === intentKey) return;
    if (
      !accessToken &&
      (action === "join-private" ||
        action === "create" ||
        (action === "matchmaking" && isGameLobby))
    ) {
      const returnTo =
        isGameLobby && urlGameType
          ? `/lobby/${urlGameType}?${searchParams.toString()}`
          : `/lobby?${searchParams.toString()}`;
      navigate(`/auth?next=${encodeURIComponent(returnTo)}`, {
        replace: true,
      });
      return;
    }
    if (action === "join-private" && accessToken) {
      consumedIntentRef.current = intentKey;
      setShowJoinPrivate(true);
      const next = new URLSearchParams(searchParams);
      next.delete("action");
      setSearchParams(next, { replace: true });
      return;
    }
    if (action === "matchmaking") setMobileTab("quick");
    if (action === "create" && accessToken) {
      consumedIntentRef.current = intentKey;
      // A dedicated game URL always overrides a generic game_type query.
      const gParam = isGameLobby ? urlGameType : searchParams.get("game_type");
      if (
        gParam &&
        ["belote", "domino", "ludo", "rami", "poker"].includes(gParam)
      ) {
        setCreateTableGame(
          gParam as "belote" | "domino" | "ludo" | "rami" | "poker",
        );
      }
      if (isGameLobby) setShowQuickCreate(true);
      else setShowCreateTable(true);
      const next = new URLSearchParams(searchParams);
      next.delete("action");
      setSearchParams(next, { replace: true });
    }
  }, [
    urlGameType,
    queryFilter,
    searchParams,
    accessToken,
    navigate,
    isGameLobby,
    setSearchParams,
  ]);

  const [tournaments, setTournaments] = useState<Tournament[]>([]);
  const [registeringTourney, setRegisteringTourney] = useState<string | null>(
    null,
  );
  const [tourneyMsg, setTourneyMsg] = useState<string | null>(null);

  useEffect(() => {
    if (
      queryFilter &&
      ["poker", "belote", "rami", "ludo", "domino", "tournaments"].includes(
        queryFilter,
      )
    ) {
      setFilter(queryFilter);
    }
  }, [queryFilter]);

  useEffect(() => {
    getTournaments(accessToken || "")
      .then((res) => setTournaments(res.results || []))
      .catch(() => undefined);
  }, [accessToken]);

  const handleRegisterTournament = async (tId: string) => {
    if (!accessToken) {
      navigate("/auth?next=/lobby");
      return;
    }
    setRegisteringTourney(tId);
    try {
      const res = await registerTournament(accessToken, tId);
      haptics.winCelebration();
      setTourneyMsg("Félicitations ! Vous êtes inscrit au tournoi.");
      setTournaments((prev) =>
        prev.map((item) => (item.id === tId ? res.tournament : item)),
      );
    } catch (err: unknown) {
      setTourneyMsg(
        err instanceof Error ? err.message : "Erreur lors de l'inscription.",
      );
    } finally {
      setRegisteringTourney(null);
    }
  };

  useEffect(() => {
    if (
      urlGameType &&
      ["poker", "belote", "rami", "ludo", "domino"].includes(urlGameType)
    ) {
      setFilter(urlGameType);
    }
  }, [urlGameType]);

  const refreshData = useCallback(() => {
    setLoading(true);
    setError("");
    setTableLoadError("");
    if (filter === "tournaments") {
      getTournaments(accessToken || "")
        .then((res) => setTournaments(res.results || []))
        .catch((reason: Error) => setError(reason.message))
        .finally(() => setLoading(false));
      return;
    }
    getTables(filter === "all" ? "Tous" : filter, accessToken || undefined)
      .then((payload) => {
        setTables(payload.results);
        setHasLoadedTables(true);
        setTablesStale(false);
      })
      .catch((reason: Error) => {
        setTableLoadError(reason.message);
        setTablesStale((prev) => prev || hasLoadedTablesRef.current);
      })
      .finally(() => setLoading(false));
  }, [filter, accessToken]);

  useEffect(() => {
    if (filter === "tournaments") return;
    let mounted = true;
    let inFlight = false;
    const refreshVisibleTables = async () => {
      if (
        !mounted ||
        inFlight ||
        document.visibilityState !== "visible" ||
        !navigator.onLine
      )
        return;
      inFlight = true;
      try {
        const payload = await getTables(
          filter === "all" ? "Tous" : filter,
          accessToken || undefined,
        );
        if (mounted) {
          setTables(payload.results);
          setHasLoadedTables(true);
          setTableLoadError("");
          setTablesStale(false);
        }
      } catch (err) {
        // Preserve the last known list on transient mobile network errors,
        // and clearly signal that the displayed list may be stale.
        if (mounted) {
          if (hasLoadedTablesRef.current) {
            setTablesStale(true);
          } else {
            setTableLoadError(
              err instanceof Error
                ? err.message
                : "Impossible de charger les tables.",
            );
          }
        }
      } finally {
        inFlight = false;
      }
    };
    const resume = () => {
      if (document.visibilityState === "visible") void refreshVisibleTables();
    };
    // Manual refresh remains available; polling is less costly on 3G/4G.
    const timer = window.setInterval(() => void refreshVisibleTables(), 15000);
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("online", resume);
    return () => {
      mounted = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", resume);
    };
  }, [filter, accessToken]);

  // StrictMode replays effects in development. The same filter/token must
  // not launch a duplicate initial table request.
  const initialRefreshKeyRef = useRef<string | null>(null);
  useEffect(() => {
    const key = `${filter}:${accessToken || "guest"}`;
    if (initialRefreshKeyRef.current === key) return;
    initialRefreshKeyRef.current = key;
    refreshData();
  }, [refreshData, filter, accessToken]);

  useEffect(() => {
    if (!accessToken) return;
    let mounted = true;
    let inFlight = false;
    const refresh = async () => {
      if (
        !mounted ||
        inFlight ||
        document.visibilityState !== "visible" ||
        !navigator.onLine
      )
        return;
      inFlight = true;
      const revision = matchmakingRevisionRef.current;
      try {
        const [, status] = await Promise.all([
          sendMatchmakingHeartbeat(accessToken, matchmakingGame),
          getMatchmakingStatus(accessToken, matchmakingGame),
        ]);
        if (mounted && revision === matchmakingRevisionRef.current) {
          setMatchStatus({
            human_online: status.human_online,
            estimated_wait_seconds: status.estimated_wait_seconds,
            ticket: status.ticket,
          });
        }
      } catch {
        // Preserve the ticket until the next successful status request.
      } finally {
        inFlight = false;
      }
    };
    const resume = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 15000);
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("online", resume);
    return () => {
      mounted = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", resume);
    };
  }, [accessToken, matchmakingGame]);

  useEffect(() => {
    if (!accessToken || matchStatus.ticket?.status !== "queued") return;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible" || !navigator.onLine) return;
      const revision = matchmakingRevisionRef.current;
      void getMatchmakingStatus(accessToken, matchmakingGame)
        .then((status) => {
          if (revision !== matchmakingRevisionRef.current) return;
          setMatchStatus({
            human_online: status.human_online,
            estimated_wait_seconds: status.estimated_wait_seconds,
            ticket: status.ticket,
          });
          if (status.ticket?.status === "matched" && status.ticket.table_code) {
            void trackEvent("human_match_found", {
              game_type: status.ticket.game_type,
              metadata: { table_code: status.ticket.table_code },
            });
            const params = status.ticket.table_id
              ? `?table_id=${encodeURIComponent(status.ticket.table_id)}`
              : "";
            navigate(
              `/game/${status.ticket.game_type}/${status.ticket.table_code}${params}`,
            );
          }
        })
        .catch(() => undefined);
    }, 2500);
    return () => window.clearInterval(timer);
  }, [accessToken, matchStatus.ticket?.status, matchmakingGame, navigate]);

  useEffect(() => {
    const ticket = matchStatus.ticket;
    if (!ticket || ticket.status !== "queued") {
      setWaitingSeconds(0);
      return;
    }
    const updateWaiting = () => {
      const elapsed = Math.max(
        0,
        Math.floor((Date.now() - Date.parse(ticket.created_at)) / 1000),
      );
      setWaitingSeconds(elapsed);
    };
    updateWaiting();
    const timer = window.setInterval(updateWaiting, 1000);
    return () => window.clearInterval(timer);
  }, [matchStatus.ticket, matchmakingGame]);

  // A matched ticket discovered on page load must remain a user-controlled
  // resume action. If this view observed the active queue, redirect when the
  // backend actually matches the players (also handles heartbeat/poll races).
  useEffect(() => {
    queueSeenRef.current = false;
  }, [matchmakingGame]);

  useEffect(() => {
    const ticket = matchStatus.ticket;
    if (ticket?.game_type !== matchmakingGame) return;
    if (ticket.status === "queued") {
      queueSeenRef.current = true;
      return;
    }
    if (
      ticket.status === "matched" &&
      queueSeenRef.current &&
      ticket.table_id &&
      ticket.table_code
    ) {
      queueSeenRef.current = false;
      navigate(
        `/game/${ticket.game_type}/${ticket.table_code}?table_id=${encodeURIComponent(ticket.table_id)}`,
        { replace: true },
      );
    }
  }, [matchStatus.ticket, matchmakingGame, navigate]);

  const findHuman = useCallback(async () => {
    if (!accessToken) {
      const target =
        isGameLobby && urlGameType
          ? `/lobby/${urlGameType}?action=matchmaking`
          : "/lobby?action=matchmaking";
      navigate(`/auth?next=${encodeURIComponent(target)}`);
      return;
    }
    // A double tap or StrictMode remount must never send concurrent queue
    // requests from this mounted lobby. The server is still authoritative.
    if (queueRequestInFlightRef.current) return;
    queueRequestInFlightRef.current = true;
    matchmakingRevisionRef.current += 1;
    setQueuePending(true);
    setMatchError("");
    setWaitingSeconds(0);
    try {
      const result = await queueMatch(accessToken, matchmakingGame, matchSize);
      setMatchStatus((current) => ({ ...current, ticket: result.ticket }));
      void trackEvent("matchmaking_started", {
        game_type: matchmakingGame,
        metadata: { source: "lobby" },
      });
      if (result.ticket.status === "matched" && result.ticket.table_code) {
        void trackEvent("human_match_found", {
          game_type: result.ticket.game_type,
          metadata: { table_code: result.ticket.table_code },
        });
        const params = result.ticket.table_id
          ? `?table_id=${encodeURIComponent(result.ticket.table_id)}`
          : "";
        navigate(
          `/game/${result.ticket.game_type}/${result.ticket.table_code}${params}`,
        );
      }
    } catch (reason) {
      void trackEvent("matchmaking_failed", {
        game_type: matchmakingGame,
        metadata: { source: "lobby" },
      });
      setMatchError(reason instanceof Error ? reason.message : t("app.error"));
    } finally {
      queueRequestInFlightRef.current = false;
      setQueuePending(false);
    }
  }, [
    accessToken,
    navigate,
    matchmakingGame,
    matchSize,
    t,
    isGameLobby,
    urlGameType,
  ]);

  useEffect(() => {
    if (!accessToken || searchParams.get("action") !== "matchmaking") return;
    const intentKey = `${urlGameType || "all"}:matchmaking`;
    if (consumedIntentRef.current === intentKey) return;
    consumedIntentRef.current = intentKey;
    const next = new URLSearchParams(searchParams);
    next.delete("action");
    setSearchParams(next, { replace: true });
    if (isGameLobby) void findHuman();
  }, [
    accessToken,
    isGameLobby,
    urlGameType,
    searchParams,
    setSearchParams,
    findHuman,
  ]);

  const cancelSearch = async () => {
    if (!accessToken || !matchStatus.ticket) return;
    matchmakingRevisionRef.current += 1;
    try {
      const response = await cancelMatch(
        accessToken,
        matchStatus.ticket.ticket_id,
      );
      // Cancellation can race a successful server allocation. Never erase
      // the only visible way back to a seat that has already been assigned.
      queueSeenRef.current = false;
      if (response.ticket.status === "matched") {
        setMatchStatus((current) => ({ ...current, ticket: response.ticket }));
        setMatchError(
          "La partie a été trouvée avant l'annulation. Rejoignez-la ci-dessous.",
        );
        return;
      }
      setMatchStatus((current) => ({ ...current, ticket: null }));
      setMatchError("");
      setWaitingSeconds(0);
      void trackEvent("matchmaking_cancelled", { game_type: matchmakingGame });
    } catch (reason) {
      setMatchError(reason instanceof Error ? reason.message : t("app.error"));
    }
  };

  const guestName = useGameStore((state) => state.guestName);
  const setGuestMode = useGameStore((state) => state.setGuestMode);
  const setSession = useGameStore((state) => state.setSession);

  const launchSimulation = async (
    gameType: "poker" | "belote" | "rami" | "ludo" | "domino",
  ) => {
    let token = accessToken;
    if (!token) {
      try {
        const auth = await createGuestToken(guestName || "Invité Salon");
        setSession(auth.access, auth.refresh);
        setGuestMode(auth.user.display_name, auth.wallet.balance);
        token = auth.access;
      } catch {
        navigate(`/auth?next=${encodeURIComponent(`/lobby/${gameType}`)}`);
        return;
      }
    }
    setStartingSimulation(gameType);
    setMatchError("");
    const botCount = lobbyBotCounts[gameType] ?? (gameType === "rami" ? 1 : 3);
    const idempotencyKey = `lobby-${gameType}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    try {
      const session = await startBotSimulation(
        token,
        gameType,
        "balanced",
        idempotencyKey,
        botCount,
      );
      void trackEvent("bot_simulation_started", {
        mode: session.mode,
        game_type: gameType,
        metadata: { session_id: session.session_id, source: "lobby" },
      });
      navigate(
        `/game/${session.game_type}/${session.table_code}?mode=demo_ai&session=${session.session_id}&table_id=${session.table_id}${session.admission_token ? `&admission_token=${session.admission_token}` : ""}`,
      );
    } catch (reason) {
      setMatchError(
        reason instanceof Error ? reason.message : t("simulationUnavailable"),
      );
    } finally {
      setStartingSimulation(null);
    }
  };

  const join = async (table: GameTable, buyIn?: number) => {
    setTableJoinError(null);
    let token = accessToken;
    if (!token) {
      try {
        const auth = await createGuestToken(guestName || "Invité");
        setSession(auth.access, auth.refresh);
        setGuestMode(auth.user.display_name, auth.wallet.balance);
        token = auth.access;
      } catch {
        navigate(
          `/auth?next=${encodeURIComponent(`/lobby/${table.game_type}?join=${table.id}`)}`,
        );
        return;
      }
    }
    if (
      table.game_type === "poker" &&
      Number(table.stake_amount) > 0 &&
      buyIn === undefined
    ) {
      setPokerBuyInTable(table);
      return;
    }
    setJoining(table.id);
    void trackEvent("table_join_attempted", {
      game_type: table.game_type,
      metadata: { source: "lobby" },
    });
    try {
      const result = await joinTable(table.id, token, undefined, buyIn);
      setTables((current) =>
        current.map((item) => (item.id === table.id ? result.table : item)),
      );
      navigate(
        `/game/${result.table.game_type}/${result.table.table_code}?table_id=${result.table.id}${result.admission_token ? `&admission_token=${result.admission_token}` : ""}`,
      );
      void trackEvent("table_joined", {
        game_type: result.table.game_type,
        metadata: { table_code: result.table.table_code, buy_in: buyIn },
      });
    } catch (reason) {
      const message =
        reason instanceof Error
          ? reason.message
          : "Impossible de rejoindre la table.";
      setTableJoinError({ id: table.id, message });
      setError(message);
      void trackEvent("table_join_failed", {
        game_type: table.game_type,
        metadata: { source: "lobby" },
      });
    } finally {
      setJoining(null);
    }
  };

  const quickGamesToShow = useMemo(() => {
    if (
      filter &&
      ["belote", "domino", "ludo", "rami", "poker"].includes(filter)
    ) {
      return [filter as "belote" | "domino" | "ludo" | "rami" | "poker"];
    }
    return ["belote", "domino", "ludo", "rami", "poker"] as const;
  }, [filter]);

  const createAndNavigate = async (
    payload: CreateTablePayload,
  ): Promise<GameTable> => {
    if (!accessToken) {
      navigate(
        `/auth?next=${encodeURIComponent(`/lobby/${payload.game_type}?action=create`)}`,
      );
      throw new Error("AUTH_REQUIRED");
    }
    void trackEvent("table_creation_started", {
      game_type: payload.game_type,
      metadata: { source: "lobby" },
    });
    const response = await createTable(accessToken, payload).catch(
      (reason: unknown) => {
        void trackEvent("table_creation_failed", {
          game_type: payload.game_type,
          metadata: { source: "lobby" },
        });
        throw reason;
      },
    );
    void trackEvent("table_created", {
      game_type: payload.game_type,
      metadata: { source: "lobby" },
    });
    const selected = (response.table || response) as GameTable;
    const tableId = response.table_id || selected.id;
    const tableCode = selected.table_code || tableId;
    const params = new URLSearchParams({ table_id: tableId });
    if (response.admission_token) {
      params.set("admission_token", response.admission_token);
    }
    setShowCreateTable(false);
    setShowQuickCreate(false);
    navigate(`/game/${selected.game_type}/${tableCode}?${params.toString()}`);
    return selected;
  };

  // Use the capabilities API in QuickCreateTableSheet instead of hard-coded
  // presets from the legacy quick-card UI.
  const handleQuickCreate = (
    gameType: "belote" | "domino" | "ludo" | "rami" | "poker",
  ) => {
    if (!accessToken) {
      navigate(
        `/auth?next=${encodeURIComponent(`/lobby/${gameType}?action=create`)}`,
      );
      return;
    }
    setCreateTableGame(gameType);
    setQuickCreating(gameType);
    setShowQuickCreate(true);
  };

  const counts = useMemo(
    () => ({
      ...countActiveLobbyTables(tables),
      tournaments: tournaments.length,
    }),
    [tables, tournaments],
  );

  const shown = selectLobbyTables(tables, { query, seatFilter, stakeFilter });

  const shownTournaments = useMemo(() => {
    return tournaments.filter((tItem) => {
      const matchesQuery = tItem.name
        .toLowerCase()
        .includes(query.toLowerCase());
      if (!matchesQuery) return false;
      if (stakeFilter === "all") return true;
      if (stakeFilter === "0") return tItem.buy_in === 0;
      return String(tItem.buy_in).includes(stakeFilter);
    });
  }, [tournaments, query, stakeFilter]);

  return (
    <div className={`lobby-claude-shell ${urlGameType ? "is-game-lobby" : ""}`}>
      {/* 1. Header with Live Status & Action Buttons */}
      {isGameLobby && selectedGameMeta ? (
        <div className="game-dedicated-header">
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: "12px",
            }}
          >
            <Link
              to="/games"
              className="button button-ghost button-small"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                color: "var(--text-secondary, #adb9c4)",
                textDecoration: "none",
                padding: "6px 10px",
              }}
            >
              <ArrowLeft size={16} />{" "}
              {t("discovery.allGames") || "Tous les jeux"}
            </Link>

            <span
              style={{
                fontSize: "13px",
                color: "var(--gold)",
                fontWeight: 600,
                background: "rgba(211, 176, 107, 0.1)",
                padding: "4px 12px",
                borderRadius: "20px",
                border: "1px solid rgba(211, 176, 107, 0.25)",
              }}
            >
              {mg ? "Azo ampiasaina" : "Disponible"} :{" "}
              {typeof user?.mgaBalance === "number"
                ? `${user.mgaBalance.toLocaleString()} Ar`
                : mg
                  ? "Tsy azo jerena ny solde"
                  : "Solde indisponible"}
            </span>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "14px",
              margin: "14px 0 10px",
            }}
          >
            <div
              style={{
                width: "48px",
                height: "48px",
                borderRadius: "14px",
                background: `${selectedGameMeta.color}22`,
                border: `1.5px solid ${selectedGameMeta.color}`,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: "26px",
                color: selectedGameMeta.color,
                flexShrink: 0,
              }}
            >
              {selectedGameMeta.icon}
            </div>
            <div>
              <span
                className="home-eyebrow"
                style={{ color: selectedGameMeta.color }}
              >
                {mg
                  ? "1 · Latabatry ny lalao voafidy"
                  : "1 · Tables du jeu choisi"}
              </span>
              <h1
                style={{
                  margin: "2px 0 0",
                  fontSize: "22px",
                  fontWeight: 800,
                }}
              >
                {selectedGameMeta.label}
              </h1>
              <p
                style={{
                  margin: "2px 0 0",
                  fontSize: "13px",
                  color: "var(--muted)",
                }}
              >
                {liveStats?.games?.[urlGameType!] &&
                  `${liveStats.games[urlGameType!].online_players} ${mg ? "mifandray" : "en ligne"} · `}
                {loading && !hasLoadedTables
                  ? mg
                    ? "Mampakatra ny latabatra…"
                    : "Chargement des tables…"
                  : tableLoadError && !hasLoadedTables
                    ? mg
                      ? "Tsy azo alaina ny latabatra"
                      : "Disponibilité indisponible"
                    : tablesStale
                      ? shown.length === 0
                        ? mg
                          ? "Tsy azo nohavaozina · mety ho lany andro"
                          : "Actualisation impossible · disponibilité incertaine"
                        : `${shown.length} ${mg ? "latabatra · mety ho lany andro" : "table(s) · données peut-être périmées"}`
                      : `${shown.length} ${mg ? "latabatra misokatra" : "table(s) ouverte(s)"}`}
              </p>
            </div>
          </div>

          {matchStatus.ticket?.status === "matched" &&
            matchStatus.ticket.table_id &&
            matchStatus.ticket.table_code && (
              <div className="game-lobby-recovery" role="status">
                <strong>
                  {mg ? "Misy lalao miandry anao" : "Une partie vous attend"}
                </strong>
                <span>
                  {mg
                    ? "Voatokana ny toeranao amin'ny latabatra hita."
                    : "Votre place est réservée dans la table trouvée."}
                </span>
                <Link
                  to={`/game/${matchStatus.ticket.game_type}/${matchStatus.ticket.table_code}?table_id=${encodeURIComponent(matchStatus.ticket.table_id)}`}
                  className="button button-gold"
                >
                  {mg ? "Hiditra amin'ny lalaoko" : "Rejoindre ma partie"}
                </Link>
              </div>
            )}
          <GameLobbyEntryActions
            gameName={selectedGameMeta.label}
            isSearching={
              matchStatus.ticket?.status === "queued" &&
              matchStatus.ticket.game_type === matchmakingGame
            }
            isStarting={queuePending}
            waitingSeconds={waitingSeconds}
            isCreating={quickCreating !== null}
            availableSizes={availableMatchSizes}
            selectedSize={
              matchStatus.ticket?.status === "queued"
                ? matchStatus.ticket.target_players
                : matchSize
            }
            onSizeChange={setMatchSize}
            onSearch={() => void findHuman()}
            onCancel={() => void cancelSearch()}
            onCreate={() => {
              if (!accessToken) {
                navigate(
                  `/auth?next=${encodeURIComponent(`/lobby/${urlGameType}?action=create`)}`,
                );
                return;
              }
              setCreateTableGame(matchmakingGame);
              setShowQuickCreate(true);
            }}
            onPrivateCode={() => {
              if (!accessToken) {
                navigate(
                  `/auth?next=${encodeURIComponent(`/lobby/${urlGameType}?action=join-private`)}`,
                );
                return;
              }
              setShowJoinPrivate(true);
            }}
            error={matchError}
          />
        </div>
      ) : (
        <div className="lobby-claude-head">
          <div className="lobby-claude-head-copy">
            <Link
              to="/games"
              className="button button-ghost button-small"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                marginBottom: "8px",
                color: "var(--text-secondary, #adb9c4)",
                textDecoration: "none",
                padding: "4px 8px",
              }}
            >
              <ArrowLeft size={15} />{" "}
              {t("discovery.allGames") || "Tous les jeux"}
            </Link>
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
                marginBottom: "4px",
              }}
            >
              <span className="home-eyebrow">
                <Compass size={13} /> Multijoueur
              </span>
              <span className="lobby-live-badge">
                <i />
                <span>
                  {matchStatus.human_online > 0
                    ? `${matchStatus.human_online} Joueurs connectés`
                    : "Tables de jeu"}
                </span>
              </span>
            </div>
            <h1>{t("discovery.lobbyTitle")}</h1>
            <p>
              Choisissez un jeu et une table disponible pour rejoindre une
              partie.
            </p>
          </div>

          <div className="lobby-claude-head-actions">
            <button
              type="button"
              className="button button-secondary button-small"
              onClick={refreshData}
              title="Rafraîchir les tables"
            >
              <RotateCw size={14} className={loading ? "spin" : ""} />{" "}
              Actualiser
            </button>
            <button
              type="button"
              className="button button-small"
              style={{
                background:
                  "linear-gradient(135deg, rgba(168, 85, 247, 0.25), rgba(99, 102, 241, 0.25))",
                border: "1px solid rgba(168, 85, 247, 0.5)",
                color: "#c084fc",
                fontWeight: 600,
              }}
              onClick={() => {
                if (!accessToken) {
                  navigate(
                    `/auth?next=${encodeURIComponent("/lobby?action=join-private")}`,
                  );
                } else {
                  setShowJoinPrivate(true);
                }
              }}
            >
              <Lock size={14} /> Rejoindre par Code
            </button>
            <button
              type="button"
              className="button button-gold button-small"
              onClick={() => {
                const chosenGame = [
                  "belote",
                  "domino",
                  "ludo",
                  "rami",
                  "poker",
                ].includes(filter)
                  ? (filter as "belote" | "domino" | "ludo" | "rami" | "poker")
                  : "belote";
                if (!accessToken) {
                  navigate(
                    `/auth?next=${encodeURIComponent(`/lobby/${chosenGame}?action=create`)}`,
                  );
                } else {
                  setCreateTableGame(chosenGame);
                  setShowCreateTable(true);
                }
              }}
            >
              <Plus size={15} /> Créer une table
            </button>
          </div>
        </div>
      )}

      {/* En mode lobby général (sans jeu sélectionné dans l'URL), afficher la navigation par jeu et recherche */}
      {!isGameLobby && (
        <>
          {/* Mobile Segmented View Switcher */}
          <div className="mobile-lobby-tabs lobby-view-tabs">
            <button
              type="button"
              className={`mobile-lobby-tab ${mobileTab === "tables" ? "active" : ""}`}
              onClick={() => {
                haptics.tabChange();
                setMobileTab("tables");
                if (filter === "tournaments") setFilter("all");
              }}
            >
              <Compass size={15} />
              <span>Tables ({counts.all})</span>
            </button>

            <button
              type="button"
              className={`mobile-lobby-tab ${mobileTab === "quick" ? "active" : ""}`}
              onClick={() => {
                haptics.tabChange();
                setMobileTab("quick");
              }}
            >
              <Zap size={15} />
              <span>Partie Rapide</span>
            </button>

            <button
              type="button"
              className={`mobile-lobby-tab ${mobileTab === "tournaments" ? "active" : ""}`}
              onClick={() => {
                haptics.tabChange();
                setMobileTab("tournaments");
                setFilter("tournaments");
              }}
            >
              <Trophy size={15} />
              <span>Tournois ({counts.tournaments})</span>
            </button>
          </div>

          {/* 2. Control Deck: Instant Human Play & Solo Bot Practice */}
          <div className="lobby-control-deck" hidden={mobileTab !== "quick"}>
            {/* Volet 1: Partie Rapide Multijoueur */}
            <div className="lobby-deck-panel panel-primary">
              <div className="lobby-deck-head">
                <div className="lobby-deck-title">
                  <Zap size={16} />
                  <span>Trouver des adversaires</span>
                </div>
                <span
                  style={{
                    fontSize: "11px",
                    color: "var(--gold)",
                    fontWeight: 600,
                  }}
                >
                  En ligne
                </span>
              </div>

              <p
                style={{ margin: 0, fontSize: "12.5px", color: "var(--muted)" }}
              >
                Lancez une recherche de joueurs pour le jeu sélectionné.
              </p>

              <div className="lobby-deck-pills">
                {(["belote", "domino", "ludo", "rami", "poker"] as const).map(
                  (g) => {
                    const meta = GAME_SUITS[g];
                    return (
                      <button
                        key={g}
                        type="button"
                        className={`lobby-deck-pill ${matchmakingGame === g ? "active" : ""}`}
                        onClick={() => {
                          setFilter(g);
                        }}
                      >
                        <span style={{ color: meta.color }}>{meta.icon}</span>
                        <span>{meta.label.split(" ")[0]}</span>
                      </button>
                    );
                  },
                )}
              </div>

              <div className="lobby-deck-status">
                <span>
                  Délai d'attente :{" "}
                  <strong>variable selon les joueurs disponibles</strong>
                </span>
                <span>
                  En ligne :{" "}
                  <strong>{matchStatus.human_online} joueur(s)</strong>
                </span>
              </div>

              {matchStatus.ticket?.status === "matched" &&
                matchStatus.ticket.table_id &&
                matchStatus.ticket.table_code && (
                  <Link
                    className="button button-gold lobby-deck-cta"
                    to={`/game/${matchStatus.ticket.game_type}/${matchStatus.ticket.table_code}?table_id=${encodeURIComponent(matchStatus.ticket.table_id)}`}
                  >
                    Rejoindre ma partie trouvée
                  </Link>
                )}
              {matchStatus.ticket?.status === "queued" ? (
                <button
                  className="button button-gold lobby-deck-cta"
                  type="button"
                  onClick={() => void cancelSearch()}
                >
                  <Loader2 size={16} className="spin" /> Annuler la recherche (
                  {waitingSeconds}s)
                </button>
              ) : (
                <button
                  className="button button-gold lobby-deck-cta"
                  type="button"
                  onClick={() => void findHuman()}
                >
                  <Zap size={16} /> Rejoindre une table (
                  {GAME_SUITS[matchmakingGame]?.label.split(" ")[0]})
                </button>
              )}

              {waitingSeconds >= 20 &&
                matchStatus.ticket?.status === "queued" && (
                  <div
                    style={{
                      fontSize: "12px",
                      color: "var(--gold)",
                      textAlign: "center",
                    }}
                  >
                    Recherche prolongée. Vous pouvez patienter ou vous entraîner
                    avec l'IA ci-contre.
                  </div>
                )}

              {matchError && (
                <div
                  className="error-banner"
                  style={{ margin: 0, fontSize: "12px", padding: "8px 12px" }}
                >
                  {matchError}
                </div>
              )}
            </div>

            {/* Volet 2: Entraînement Solo (IA) */}
            <div className="lobby-deck-panel">
              <div className="lobby-deck-head">
                <div className="lobby-deck-title">
                  <Bot size={16} />
                  <span>Entraînement Solo & Découverte (IA)</span>
                </div>
                <span
                  style={{
                    fontSize: "11px",
                    color: "#10b981",
                    fontWeight: 600,
                  }}
                >
                  100% Gratuit
                </span>
              </div>

              <p
                style={{ margin: 0, fontSize: "12.5px", color: "var(--muted)" }}
              >
                Pratiquez librement vos combinaisons et tactiques contre des
                bots déclarés et équitables.
              </p>

              <BotCountSelector
                gameType={matchmakingGame}
                value={
                  lobbyBotCounts[matchmakingGame] ??
                  (matchmakingGame === "rami" ? 1 : 3)
                }
                onChange={(v) => setLobbyBotCount(matchmakingGame, v)}
                disabled={startingSimulation === matchmakingGame}
              />

              <button
                type="button"
                className="button button-secondary lobby-deck-cta"
                onClick={() => void launchSimulation(matchmakingGame)}
                disabled={startingSimulation === matchmakingGame}
              >
                <Sparkles size={15} />
                {startingSimulation === matchmakingGame
                  ? "Lancement de la simulation..."
                  : `Démarrer contre les Bots (${GAME_SUITS[matchmakingGame]?.label.split(" ")[0]})`}
              </button>
            </div>
          </div>

          {/* 3. Category Navigation Ribbon */}
          <div className="lobby-category-ribbon">
            {[
              {
                key: "all",
                label: "Toutes les tables",
                icon: "★",
                count: counts.all,
                online: liveStats?.total_online_players,
              },
              {
                key: "belote",
                label: "Belote Malagasy",
                icon: "♥",
                count: counts.belote,
                online: liveStats?.games?.belote?.online_players,
              },
              {
                key: "domino",
                label: "Domino Double-Six",
                icon: "🁓",
                count: counts.domino,
                online: liveStats?.games?.domino?.online_players,
              },
              {
                key: "ludo",
                label: "Ludo Mada",
                icon: "🎲",
                count: counts.ludo,
                online: liveStats?.games?.ludo?.online_players,
              },
              {
                key: "rami",
                label: "Rami Malagasy",
                icon: "♦",
                count: counts.rami,
                online: liveStats?.games?.rami?.online_players,
              },
              {
                key: "poker",
                label: "Poker Texas Hold'em",
                icon: "♠",
                count: counts.poker,
                online: liveStats?.games?.poker?.online_players,
              },
              {
                key: "tournaments",
                label: "Tournois & Sit & Go",
                icon: "🏆",
                count: counts.tournaments,
                online: 0,
              },
            ].map((tab) => (
              <button
                key={tab.key}
                type="button"
                className={`lobby-cat-tab ${filter === tab.key ? "active" : ""}`}
                aria-pressed={filter === tab.key}
                onClick={() => {
                  setFilter(tab.key);
                  setSearchParams({ filter: tab.key });
                }}
              >
                <span style={{ color: "var(--gold)" }}>{tab.icon}</span>
                <span>{tab.label}</span>
                <span className="lobby-cat-count">
                  {tab.key === "tournaments"
                    ? tab.count
                    : hasLoadedTables && !tableLoadError && !tablesStale
                      ? tab.count
                      : "—"}
                </span>
                {Boolean(tab.online && tab.online > 0) && (
                  <span
                    style={{
                      fontSize: "10px",
                      color: "#38bdf8",
                      marginLeft: "4px",
                      fontWeight: 600,
                    }}
                  >
                    · {tab.online}👥
                  </span>
                )}
              </button>
            ))}
          </div>

          {/* 4. Unified Search & Stakes Bar */}
          <details className="lobby-filters-details" open={!urlGameType}>
            <summary>Rechercher et filtrer les tables</summary>
            <div className="lobby-search-filter-bar">
              <div className="lobby-search-input-wrap">
                <Search size={16} />
                <input
                  aria-label="Rechercher une table"
                  placeholder="Rechercher une table…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                {query && (
                  <button
                    type="button"
                    aria-label="Effacer la recherche"
                    onClick={() => setQuery("")}
                    style={{
                      border: 0,
                      background: "none",
                      color: "var(--muted)",
                      cursor: "pointer",
                      fontSize: "16px",
                    }}
                  >
                    ×
                  </button>
                )}
              </div>

              <div
                className="stake-chips-scroll"
                style={{ margin: 0, flex: "none" }}
              >
                {[
                  { key: "all", label: "Tous les minima" },
                  { key: "0", label: "Sans minimum" },
                  { key: "200", label: "200 Ar" },
                  { key: "500", label: "500 Ar" },
                  { key: "1000", label: "1 000 Ar" },
                  { key: "2000", label: "2 000 Ar" },
                  { key: "5000", label: "5 000 Ar" },
                  { key: "10000", label: "10 000 Ar+" },
                ].map((chip) => (
                  <button
                    key={chip.key}
                    type="button"
                    className={`stake-chip ${stakeFilter === chip.key ? "active" : ""}`}
                    onClick={() => setStakeFilter(chip.key)}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            </div>
          </details>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              margin: "24px 0 14px",
            }}
          >
            <h2 style={{ margin: 0, fontSize: "17px", fontWeight: 700 }}>
              {t("discovery.online", "Tables actives en attente de joueurs")}
            </h2>
            {filter !== "tournaments" && (
              <span style={{ fontSize: "12px", color: "var(--muted)" }}>
                {loading && !hasLoadedTables
                  ? mg
                    ? "Mampakatra…"
                    : "Chargement…"
                  : tableLoadError && !hasLoadedTables
                    ? mg
                      ? "Tsy azo alaina"
                      : "Indisponible"
                    : tablesStale
                      ? shown.length === 0
                        ? mg
                          ? "Tsy azo nohavaozina (mety ho lany andro)"
                          : "Actualisation impossible (périmé)"
                        : `${shown.length} ${mg ? "latabatra · mety ho lany andro" : "table(s) · périmé"}`
                      : `${shown.length} ${mg ? "latabatra misokatra" : "table(s) ouverte(s)"}`}
              </span>
            )}
          </div>
        </>
      )}
      {isGameLobby && (
        <section
          className="game-lobby-filters"
          aria-label={mg ? "Hanivana latabatra" : "Filtrer les tables"}
        >
          <label className="game-lobby-search-field">
            <Search size={17} aria-hidden="true" />
            <span className="sr-only">
              {mg ? "Hitady latabatra" : "Rechercher une table"}
            </span>
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={
                mg ? "Hitady latabatra..." : "Rechercher une table..."
              }
              aria-label={mg ? "Hitady latabatra" : "Rechercher une table"}
            />
          </label>
          <label className="game-lobby-select-field">
            <span className="sr-only">{mg ? "Toerana" : "Disponibilité"}</span>
            <select
              value={seatFilter}
              onChange={(event) =>
                setSeatFilter(
                  event.target.value as "all" | "available" | "mine",
                )
              }
            >
              <option value="all">
                {mg ? "Latabatra rehetra" : "Toutes les tables"}
              </option>
              <option value="available">
                {mg ? "Misy toerana" : "Places disponibles"}
              </option>
              <option value="mine">{mg ? "Ny latabatro" : "Mes tables"}</option>
            </select>
          </label>
        </section>
      )}
      {isGameLobby && (
        <div className="game-lobby-table-heading">
          <h2>{t("discovery.availableTables")}</h2>
          <span>
            {loading && !hasLoadedTables
              ? mg
                ? "Mampakatra…"
                : "Chargement…"
              : tableLoadError && !hasLoadedTables
                ? mg
                  ? "Tsy azo alaina"
                  : "Indisponible"
                : tablesStale
                  ? shown.length === 0
                    ? mg
                      ? "Tsy azo nohavaozina"
                      : "Actualisation impossible"
                    : `${shown.length} ${shown.length === 1 ? "table" : "tables"} · ${mg ? "mety ho lany andro" : "périmé"}`
                  : `${shown.length} ${shown.length === 1 ? "table" : "tables"}`}
          </span>
        </div>
      )}
      {tablesStale && filter !== "tournaments" && (
        <div className="lobby-stale-banner" role="alert">
          <span>
            {shown.length === 0
              ? mg
                ? "Tsy azo nohavaozina — foana ny lisitra farany fantatra ary mety ho lany andro."
                : "Actualisation impossible — la dernière liste connue était vide et peut être périmée."
              : mg
                ? "Tsy azo nohavaozina ny lisitra — mety ho lany andro ireto latabatra ireto."
                : "Actualisation impossible — cette liste de tables peut être périmée."}
          </span>
          <button
            type="button"
            className="button button-secondary button-small"
            onClick={refreshData}
            disabled={loading}
          >
            <RotateCw size={14} className={loading ? "spin" : ""} />{" "}
            {mg ? "Andramo indray" : "Réessayer"}
          </button>
        </div>
      )}
      {/* 5. Main Content: Tournaments or Regular Table Cards Grid */}
      {filter === "tournaments" ? (
        <div className="tournaments-lobby-section">
          {tourneyMsg && (
            <div
              style={{
                marginBottom: "20px",
                padding: "14px 18px",
                background: "rgba(211, 176, 107, 0.15)",
                border: "1px solid rgba(211, 176, 107, 0.4)",
                borderRadius: "12px",
                color: "var(--gold)",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <div
                style={{ display: "flex", alignItems: "center", gap: "10px" }}
              >
                <Trophy size={18} />
                <span style={{ fontWeight: 500 }}>{tourneyMsg}</span>
              </div>
              <button
                type="button"
                onClick={() => setTourneyMsg(null)}
                style={{
                  background: "none",
                  border: 0,
                  color: "var(--gold)",
                  cursor: "pointer",
                  fontSize: "18px",
                }}
              >
                ×
              </button>
            </div>
          )}

          {loading ? (
            <div className="lobby-cards-grid">
              {Array.from({ length: 3 }).map((_, i) => (
                <div
                  key={i}
                  className="casino-table-card"
                  style={{ minHeight: "220px", opacity: 0.6 }}
                >
                  <div
                    className="skeleton-line short"
                    style={{ height: "24px", marginBottom: "14px" }}
                  />
                  <div
                    className="skeleton-line"
                    style={{ height: "40px", marginBottom: "14px" }}
                  />
                  <div className="skeleton-line" style={{ height: "40px" }} />
                </div>
              ))}
            </div>
          ) : shownTournaments.length === 0 ? (
            <div
              className="empty-note"
              style={{
                padding: "40px 20px",
                textAlign: "center",
                borderRadius: "14px",
              }}
            >
              <Trophy
                size={40}
                style={{ color: "var(--gold)", marginBottom: "12px" }}
              />
              <p
                style={{
                  fontSize: "16px",
                  color: "var(--text)",
                  margin: "0 0 8px",
                  fontWeight: 600,
                }}
              >
                Aucun tournoi disponible pour ce filtre.
              </p>
              <span style={{ fontSize: "13px", color: "var(--muted)" }}>
                Les tournois Sit & Go démarrent dès que la table est complète.
                Revenez vite !
              </span>
            </div>
          ) : (
            <div className="lobby-cards-grid">
              {shownTournaments.map((tItem) => {
                const fillPercent = Math.min(
                  100,
                  Math.round(
                    (tItem.registered_count / tItem.max_players) * 100,
                  ),
                );
                const isFull = tItem.registered_count >= tItem.max_players;

                return (
                  <div
                    key={tItem.id}
                    className="casino-table-card tournament-card"
                  >
                    <div className="table-card-header">
                      <div className="table-card-title-group">
                        <div
                          className="table-card-symbol"
                          style={{
                            background: "rgba(211, 176, 107, 0.15)",
                            color: "var(--gold)",
                            border: "1px solid rgba(211, 176, 107, 0.3)",
                          }}
                        >
                          <Trophy size={18} />
                        </div>
                        <div>
                          <h3>{tItem.name}</h3>
                          <span>
                            {tItem.format === "sit_and_go"
                              ? "⚡ Sit & Go Turbo"
                              : "🏆 Tournoi MTT"}{" "}
                            · {tItem.game_type.toUpperCase()}
                          </span>
                        </div>
                      </div>

                      <span
                        className={`table-card-live-pill ${tItem.status === "running" ? "running" : "waiting"}`}
                      >
                        <i />
                        <span>
                          {tItem.status === "running"
                            ? "En cours"
                            : "Inscriptions"}
                        </span>
                      </span>
                    </div>

                    <div className="table-card-body">
                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns: "1fr 1fr",
                          gap: "10px",
                          margin: "12px 0",
                          background: "rgba(255,255,255,0.03)",
                          padding: "12px",
                          borderRadius: "10px",
                        }}
                      >
                        <div>
                          <span
                            style={{
                              fontSize: "11px",
                              color: "var(--muted)",
                              display: "block",
                            }}
                          >
                            Buy-in
                          </span>
                          <strong style={{ fontSize: "14px", color: "#fff" }}>
                            {tItem.buy_in === 0
                              ? "Gratuit (Freeroll)"
                              : `${tItem.buy_in.toLocaleString("fr-FR")} Ar`}
                          </strong>
                        </div>
                        <div>
                          <span
                            style={{
                              fontSize: "11px",
                              color: "var(--muted)",
                              display: "block",
                            }}
                          >
                            Prize Pool Garanti
                          </span>
                          <strong
                            style={{ fontSize: "14px", color: "var(--gold)" }}
                          >
                            {tItem.prize_pool.toLocaleString("fr-FR")} Ar
                          </strong>
                        </div>
                        <div>
                          <span
                            style={{
                              fontSize: "11px",
                              color: "var(--muted)",
                              display: "block",
                            }}
                          >
                            Tapis de départ
                          </span>
                          <span
                            style={{
                              fontSize: "13px",
                              color: "#fff",
                              fontWeight: 600,
                            }}
                          >
                            {tItem.starting_chips.toLocaleString("fr-FR")}{" "}
                            jetons
                          </span>
                        </div>
                        <div>
                          <span
                            style={{
                              fontSize: "11px",
                              color: "var(--muted)",
                              display: "block",
                            }}
                          >
                            Niveau des blinds
                          </span>
                          <span
                            style={{
                              fontSize: "13px",
                              color: "#fff",
                              fontWeight: 600,
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "4px",
                            }}
                          >
                            <Timer size={13} /> {tItem.blind_interval_minutes}{" "}
                            min
                          </span>
                        </div>
                      </div>

                      <div style={{ marginTop: "10px" }}>
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            fontSize: "12px",
                            marginBottom: "6px",
                          }}
                        >
                          <span style={{ color: "var(--muted)" }}>
                            Joueurs inscrits
                          </span>
                          <span style={{ color: "#fff", fontWeight: 600 }}>
                            {tItem.registered_count} / {tItem.max_players} (
                            {fillPercent}%)
                          </span>
                        </div>
                        <div
                          style={{
                            width: "100%",
                            height: "6px",
                            background: "rgba(255,255,255,0.08)",
                            borderRadius: "4px",
                            overflow: "hidden",
                          }}
                        >
                          <div
                            style={{
                              width: `${fillPercent}%`,
                              height: "100%",
                              background:
                                fillPercent >= 100
                                  ? "var(--accent)"
                                  : "var(--gold)",
                              borderRadius: "4px",
                              transition: "width 0.4s ease",
                            }}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="table-card-footer">
                      {tItem.registered ? (
                        <div
                          style={{
                            width: "100%",
                            padding: "10px",
                            textAlign: "center",
                            background: "rgba(34, 197, 94, 0.15)",
                            border: "1px solid rgba(34, 197, 94, 0.35)",
                            borderRadius: "8px",
                            color: "#4ade80",
                            fontWeight: 600,
                            fontSize: "13px",
                          }}
                        >
                          <CheckCircle2
                            size={15}
                            style={{
                              display: "inline-block",
                              verticalAlign: "middle",
                              marginRight: "6px",
                            }}
                          />
                          Vous êtes inscrit
                        </div>
                      ) : isFull ? (
                        <button
                          type="button"
                          className="button button-secondary table-card-join-btn"
                          disabled
                        >
                          Tournoi Complet
                        </button>
                      ) : accessToken ? (
                        <button
                          type="button"
                          className="button button-gold table-card-join-btn"
                          onClick={() =>
                            void handleRegisterTournament(tItem.id)
                          }
                          disabled={registeringTourney === tItem.id}
                        >
                          {registeringTourney === tItem.id ? (
                            <>
                              <Loader2 size={16} className="spin" />{" "}
                              Inscription...
                            </>
                          ) : (
                            <>
                              S'inscrire (
                              {tItem.buy_in === 0
                                ? "Gratuit"
                                : `${tItem.buy_in.toLocaleString("fr-FR")} Ar`}
                              ) <ArrowUpRight size={16} />
                            </>
                          )}
                        </button>
                      ) : (
                        <Link
                          to="/auth?next=%2Flobby%3Ffilter%3Dtournaments"
                          className="button button-gold table-card-join-btn"
                        >
                          Se connecter pour jouer <ArrowUpRight size={16} />
                        </Link>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : loading ? (
        <div className="lobby-cards-grid">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="casino-table-card"
              style={{ minHeight: "200px", opacity: 0.6 }}
            >
              <div
                className="skeleton-line short"
                style={{ height: "20px", marginBottom: "14px" }}
              />
              <div
                className="skeleton-line"
                style={{ height: "36px", marginBottom: "14px" }}
              />
              <div className="skeleton-line" style={{ height: "36px" }} />
            </div>
          ))}
        </div>
      ) : shown.length === 0 ? (
        <LobbyEmptyState
          gameName={isGameLobby ? selectedGameMeta?.label : undefined}
          failed={Boolean(tableLoadError) && !hasLoadedTables}
          stale={tablesStale}
          filtered={Boolean(
            query.trim() || stakeFilter !== "all" || seatFilter !== "all",
          )}
          onReset={() => {
            setQuery("");
            setStakeFilter("all");
            setSeatFilter("all");
          }}
          onRefresh={refreshData}
          onFindPlayers={() => {
            if (isGameLobby) void findHuman();
            else navigate("/games?intent=matchmaking");
          }}
          onCreate={() => {
            if (!accessToken) {
              const target = isGameLobby
                ? `/lobby/${matchmakingGame}?action=create`
                : "/games?intent=create";
              navigate(`/auth?next=${encodeURIComponent(target)}`);
              return;
            }
            setCreateTableGame(matchmakingGame);
            if (isGameLobby) setShowQuickCreate(true);
            else navigate("/games?intent=create");
          }}
        />
      ) : (
        <div
          className={isGameLobby ? "game-lobby-table-list" : "lobby-cards-grid"}
        >
          {shown.map((table) => {
            if (isGameLobby) {
              return (
                <TableAvailabilityCard
                  key={table.id}
                  table={table}
                  isJoining={joining === table.id}
                  error={
                    tableJoinError?.id === table.id
                      ? tableJoinError.message
                      : undefined
                  }
                  onJoin={() => void join(table)}
                />
              );
            }
            const live = table.status === "running";
            const meta = GAME_SUITS[table.game_type] ?? {
              icon: "♠",
              color: "var(--gold)",
              label: table.game_type,
            };
            const isFull = table.player_count >= table.max_players;

            return (
              <div
                key={table.id}
                className={`casino-table-card game-${table.game_type}`}
                style={{ borderTop: `3px solid ${meta.color}` }}
              >
                <div className="table-card-header">
                  <div className="table-card-title-group">
                    <div
                      className="table-card-symbol"
                      style={{
                        background: `${meta.color}1a`,
                        color: meta.color,
                        border: `1px solid ${meta.color}33`,
                      }}
                    >
                      {meta.icon}
                    </div>
                    <div>
                      <h3>{table.name}</h3>
                      <span>
                        {meta.label.split(" ")[0]} · {table.max_players} Joueurs
                      </span>
                    </div>
                  </div>

                  <span
                    className={`table-card-live-pill ${live ? "running" : "waiting"}`}
                  >
                    <i />
                    <span>{live ? "En cours" : t("discovery.open")}</span>
                  </span>
                </div>

                <div className="table-card-body">
                  <div className="table-seats-row">
                    <span style={{ fontSize: "12px", color: "var(--muted)" }}>
                      Sièges :
                    </span>
                    <strong style={{ fontSize: "12px", color: "#fff" }}>
                      {table.player_count} / {table.max_players} places occupées
                    </strong>
                  </div>

                  <div className="table-seats-dots">
                    {Array.from({ length: table.max_players }).map(
                      (_, sIdx) => (
                        <span
                          key={sIdx}
                          className={`seat-dot ${sIdx < table.player_count ? "occupied" : ""}`}
                          title={
                            sIdx < table.player_count
                              ? "Siège occupé"
                              : "Siège libre"
                          }
                        />
                      ),
                    )}
                  </div>

                  <div className="table-stakes-row">
                    <span style={{ color: "var(--muted)" }}>Enjeux :</span>
                    <span className="table-stakes-val">
                      {table.stakes || "Gratuit"}
                    </span>
                    <span
                      style={{
                        marginLeft: "auto",
                        fontSize: "11px",
                        color: "#38bdf8",
                        background: "rgba(56, 189, 248, 0.12)",
                        border: "1px solid rgba(56, 189, 248, 0.25)",
                        padding: "2px 7px",
                        borderRadius: "5px",
                        fontWeight: 600,
                      }}
                      title="Durée de réflexion par tour"
                    >
                      ⏱️ {table.turn_duration || 15}s
                    </span>
                  </div>

                  {table.is_private && (
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        padding: "4px 8px",
                        borderRadius: "6px",
                        background: "rgba(168, 85, 247, 0.12)",
                        border: "1px solid rgba(168, 85, 247, 0.3)",
                        fontSize: "11px",
                        color: "#c084fc",
                        marginTop: "6px",
                      }}
                    >
                      <span
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "4px",
                        }}
                      >
                        <Lock size={12} /> Salle Privée
                      </span>
                      {table.access_code && (
                        <span
                          style={{
                            fontWeight: 700,
                            letterSpacing: "1px",
                            cursor: "pointer",
                            background: "rgba(168, 85, 247, 0.25)",
                            padding: "1px 6px",
                            borderRadius: "4px",
                          }}
                          title="Cliquer pour copier le code"
                          onClick={(e) => {
                            e.stopPropagation();
                            void navigator.clipboard.writeText(
                              table.access_code || "",
                            );
                            alert(`Code copié : ${table.access_code}`);
                          }}
                        >
                          Code: {table.access_code} 📋
                        </span>
                      )}
                    </div>
                  )}

                  {table.club_name && (
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "6px",
                        fontSize: "11px",
                        color: "var(--gold)",
                        flexWrap: "wrap",
                      }}
                    >
                      <span
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "4px",
                        }}
                      >
                        <Users size={12} /> Club : {table.club_name}
                      </span>
                      {table.club_is_certified && (
                        <span
                          title="Club Certifié MDG"
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "3px",
                            padding: "1px 6px",
                            background: "rgba(211, 176, 107, 0.2)",
                            border: "1px solid rgba(211, 176, 107, 0.4)",
                            borderRadius: "10px",
                            fontSize: "10px",
                            color: "var(--gold)",
                            fontWeight: 600,
                          }}
                        >
                          <ShieldCheck size={11} strokeWidth={2.4} /> Certifié
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <div className="table-card-footer">
                  <button
                    type="button"
                    className={`button ${live || isFull ? "button-secondary" : "button-gold"} table-card-join-btn`}
                    onClick={() => join(table)}
                    disabled={
                      joining === table.id ||
                      table.status === "finished" ||
                      isFull
                    }
                  >
                    {joining === table.id ? (
                      <>
                        <Loader2 size={16} className="spin" /> Connexion...
                      </>
                    ) : isFull ? (
                      "Table complète"
                    ) : live ? (
                      <>
                        Rejoindre la partie <ArrowUpRight size={16} />
                      </>
                    ) : (
                      <>
                        Prendre place <ArrowUpRight size={16} />
                      </>
                    )}
                  </button>

                  <div className="table-card-secondary-row">
                    <Link
                      to={`/game/${table.game_type}/${table.table_code}?mode=spectator`}
                      style={{
                        color: "var(--muted)",
                        textDecoration: "none",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "4px",
                      }}
                    >
                      <Eye size={13} /> Mode spectateur
                    </Link>

                    <button
                      type="button"
                      onClick={() => void launchSimulation(table.game_type)}
                      disabled={startingSimulation !== null}
                      style={{
                        border: 0,
                        background: "none",
                        color: "var(--muted)",
                        cursor: "pointer",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "4px",
                      }}
                    >
                      <Bot size={13} /> Démo IA
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Actions secondaires et statistiques */}
      {isGameLobby && selectedGameMeta ? (
        <div style={{ marginTop: "24px" }}>
          <details
            className="lobby-secondary-details"
            style={{
              marginTop: "20px",
              border: "1px solid var(--border)",
              borderRadius: "14px",
              padding: "14px 16px",
              background: "rgba(21, 29, 37, 0.6)",
            }}
          >
            <summary
              style={{
                cursor: "pointer",
                color: "var(--gold)",
                fontWeight: 600,
                fontSize: "14px",
              }}
            >
              Parties en cours et statistiques d'audience
            </summary>
            <div style={{ marginTop: "16px" }}>
              <LiveStatsTicker />
            </div>
          </details>
        </div>
      ) : (
        <>
          {/* Barre de Télémétrie Joueurs Réels & Tables en Cours */}
          <details className="lobby-activity-details">
            <summary>Activité des joueurs</summary>
            <LiveStatsTicker
              activeGameFilter={filter}
              onSelectGame={(g) => {
                setFilter(g);
                setSearchParams({ filter: g });
              }}
            />
          </details>

          {/* Raccourcis de Création de Table par Jeu */}
          {filter !== "tournaments" && (
            <details className="lobby-quick-create-section">
              <summary>Création express</summary>
              <div className="lobby-quick-create-header">
                <h2>
                  <Sparkles size={16} />
                  <span>
                    {t(
                      "discovery.quickShortcuts",
                      "Raccourcis de création instantanée",
                    )}
                  </span>
                </h2>
                <button
                  type="button"
                  className="button button-gold button-small"
                  onClick={() => {
                    const chosenGame = [
                      "belote",
                      "domino",
                      "ludo",
                      "rami",
                      "poker",
                    ].includes(filter)
                      ? (filter as
                          "belote" | "domino" | "ludo" | "rami" | "poker")
                      : "belote";
                    if (!accessToken) {
                      navigate(
                        `/auth?next=${encodeURIComponent(`/lobby/${chosenGame}?action=create`)}`,
                      );
                    } else {
                      setCreateTableGame(chosenGame);
                      setShowCreateTable(true);
                    }
                  }}
                >
                  <Plus size={14} />{" "}
                  {t("discovery.createCustom", "Table personnalisée")}
                </button>
              </div>

              <div className="lobby-quick-create-grid">
                {quickGamesToShow.map((gKey) => {
                  const meta = GAME_SUITS[gKey];
                  const isBusy = quickCreating === gKey;
                  return (
                    <div key={gKey} className="lobby-quick-card">
                      <div className="lobby-quick-card-top">
                        <div
                          className="lobby-quick-card-suit"
                          style={{ color: meta.color }}
                        >
                          {meta.icon}
                        </div>
                        <div className="lobby-quick-card-info">
                          <h3>{meta.label.split(" ")[0]}</h3>
                          <span>
                            {mg
                              ? "Safidio ny isan'ny mpilalao · Tsy misy vola"
                              : "Nombre de joueurs au choix · Sans mise"}
                          </span>
                        </div>
                      </div>

                      <div className="lobby-quick-card-actions">
                        <button
                          type="button"
                          className="button button-gold lobby-quick-instant-btn"
                          onClick={() => handleQuickCreate(gKey)}
                          disabled={Boolean(quickCreating)}
                        >
                          {isBusy ? (
                            <Loader2 size={14} className="spin" />
                          ) : (
                            <Zap size={14} />
                          )}
                          <span>
                            {isBusy
                              ? mg
                                ? "Manomana..."
                                : "Préparation..."
                              : mg
                                ? "Hamorona latabatra"
                                : "Créer une table"}
                          </span>
                        </button>
                        <button
                          type="button"
                          className="button button-secondary lobby-quick-tune-btn"
                          title={`Personnaliser ${meta.label}`}
                          aria-label={`Personnaliser ${meta.label}`}
                          onClick={() => {
                            setCreateTableGame(gKey);
                            setShowCreateTable(true);
                          }}
                        >
                          <Sliders size={15} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </details>
          )}
        </>
      )}

      <QuickCreateTableSheet
        game={createTableGame}
        isOpen={showQuickCreate}
        onClose={() => {
          setShowQuickCreate(false);
          setQuickCreating(null);
        }}
        onAdvanced={() => {
          setShowQuickCreate(false);
          setQuickCreating(null);
          setShowCreateTable(true);
        }}
        onSubmit={createAndNavigate}
      />

      {/* Detailed configuration remains available from the quick sheet. */}
      <CreateTableModal
        initialGameType={createTableGame}
        isOpen={showCreateTable}
        onClose={() => setShowCreateTable(false)}
        onSubmit={createAndNavigate}
      />

      {/* Modal Rejoindre une Table Privée par Code */}
      <JoinPrivateTableModal
        isOpen={showJoinPrivate}
        accessToken={accessToken || ""}
        onClose={() => setShowJoinPrivate(false)}
        onJoined={(table, admissionToken) => {
          setShowJoinPrivate(false);
          const admissionQuery = admissionToken
            ? `?table_id=${table.id}&admission_token=${admissionToken}`
            : `?table_id=${table.id}`;
          navigate(
            `/game/${table.game_type}/${table.table_code}${admissionQuery}`,
          );
        }}
      />

      {pokerBuyInTable && (
        <PokerBuyInModal
          isOpen={Boolean(pokerBuyInTable)}
          tableName={pokerBuyInTable.name}
          minStake={pokerBuyInTable.stake_amount || 5000}
          availableBalance={user?.mgaBalance ?? 0}
          onClose={() => setPokerBuyInTable(null)}
          onConfirm={(chosenBuyIn) => {
            const tbl = pokerBuyInTable;
            setPokerBuyInTable(null);
            void join(tbl, chosenBuyIn);
          }}
        />
      )}

      {error && (
        <div className="empty-note" style={{ color: "var(--red)" }}>
          <span>{error}</span>
        </div>
      )}

      <div
        className="empty-note"
        style={{
          display: "flex",
          alignItems: "center",
          gap: "8px",
          justifyContent: "center",
        }}
      >
        <Lock size={15} />
        <span>
          Les tables privées ne sont accessibles qu'avec leur lien d'invitation
          ou code unique.
        </span>
      </div>

      <div
        style={{
          marginTop: "32px",
          display: "flex",
          flexDirection: "column",
          gap: "16px",
        }}
      >
        <GameActivitySummary gameType={filter} />
        <UniquePlayerStats gameType={filter} />
      </div>
    </div>
  );
}
