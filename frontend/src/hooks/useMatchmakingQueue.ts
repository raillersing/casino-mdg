import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  cancelMatch,
  getMatchmakingStatus,
  queueMatch,
  sendMatchmakingHeartbeat,
  type MatchmakingTicket,
} from "@services/games";
import { trackEvent } from "@services/analytics";

type Game = MatchmakingTicket["game_type"];
type Status = {
  human_online: number;
  estimated_wait_seconds: number | null;
  ticket: MatchmakingTicket | null;
};
type Scope = {
  token: string | null;
  game: Game;
  active: boolean;
  revision: number;
  polling: boolean;
  heartbeatAt: number;
  seenQueue: boolean;
  resumeOnly: boolean;
  navigated: string | null;
};
type Snapshot = {
  scope: Scope;
  status: Status;
  error: string;
  pending: boolean;
};
const emptyStatus: Status = {
  human_online: 0,
  estimated_wait_seconds: null,
  ticket: null,
};

export function useMatchmakingQueue(
  token: string | null,
  game: Game,
  navigateToMatch: (ticket: MatchmakingTicket) => void,
  fallbackError: string,
) {
  const scope = useMemo<Scope>(
    () => ({
      token,
      game,
      active: false,
      revision: 0,
      polling: false,
      heartbeatAt: 0,
      seenQueue: false,
      resumeOnly: false,
      navigated: null,
    }),
    [token, game],
  );
  const empty = useMemo<Snapshot>(
    () => ({ scope, status: emptyStatus, error: "", pending: false }),
    [scope],
  );
  const [snapshot, setSnapshot] = useState(empty);
  const current = snapshot.scope === scope ? snapshot : empty;
  // Serialize mutations even across game switches in the same mounted lobby.
  const mutation = useRef<Scope | null>(null);
  const navigateRef = useRef(navigateToMatch);
  useEffect(() => {
    navigateRef.current = navigateToMatch;
  }, [navigateToMatch]);
  const [busy, setBusy] = useState(false);
  const [waitingSeconds, setWaitingSeconds] = useState(0);
  const update = useCallback(
    (change: (previous: Snapshot) => Snapshot) => {
      if (!scope.active) return;
      setSnapshot((previous) =>
        scope.active
          ? change(previous.scope === scope ? previous : empty)
          : previous,
      );
    },
    [scope, empty],
  );
  const setMatchError = useCallback(
    (error: string) => update((previous) => ({ ...previous, error })),
    [update],
  );
  const acceptTicket = useCallback(
    (ticket: MatchmakingTicket | null, autoNavigate: boolean) => {
      if (!scope.active) return;
      if (ticket?.game_type !== scope.game) {
        scope.seenQueue = false;
        return;
      }
      if (ticket.status === "queued" && !scope.resumeOnly)
        scope.seenQueue = true;
      if (
        ticket.status === "matched" &&
        autoNavigate &&
        scope.seenQueue &&
        ticket.table_id &&
        ticket.table_code &&
        scope.navigated !== ticket.ticket_id
      ) {
        scope.seenQueue = false;
        scope.navigated = ticket.ticket_id;
        void trackEvent("human_match_found", { game_type: scope.game });
        navigateRef.current(ticket);
      }
      if (ticket.status !== "queued") scope.seenQueue = false;
    },
    [scope],
  );

  const refresh = useCallback(
    async (heartbeat: boolean) => {
      if (
        !scope.active ||
        !scope.token ||
        scope.polling ||
        mutation.current ||
        document.visibilityState !== "visible" ||
        !navigator.onLine
      )
        return;
      scope.polling = true;
      const revision = scope.revision;
      try {
        if (heartbeat || Date.now() >= scope.heartbeatAt) {
          await sendMatchmakingHeartbeat(scope.token, scope.game);
          scope.heartbeatAt = Date.now() + 15000;
        }
        if (!scope.active || revision !== scope.revision) return;
        const status = await getMatchmakingStatus(scope.token, scope.game);
        if (!scope.active || revision !== scope.revision) return;
        const ticket =
          status.ticket?.game_type === scope.game ? status.ticket : null;
        update((previous) => ({
          ...previous,
          status: {
            human_online: status.human_online,
            estimated_wait_seconds: status.estimated_wait_seconds,
            ticket,
          },
        }));
        acceptTicket(ticket, true);
      } catch {
        // Keep the last confirmed ticket during a transient outage.
      } finally {
        scope.polling = false;
      }
    },
    [scope, update, acceptTicket],
  );

  useEffect(() => {
    scope.active = true;
    const revision = ++scope.revision;
    const resume = () => void refresh(true);
    void Promise.resolve().then(() => {
      if (scope.active && revision === scope.revision) resume();
    });
    const heartbeat = window.setInterval(resume, 15000);
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("online", resume);
    return () => {
      scope.active = false;
      scope.revision += 1;
      scope.seenQueue = false;
      window.clearInterval(heartbeat);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", resume);
    };
  }, [scope, refresh]);

  const queued = current.status.ticket?.status === "queued";
  useEffect(() => {
    if (!queued) return;
    const timer = window.setInterval(() => void refresh(false), 2500);
    return () => window.clearInterval(timer);
  }, [queued, refresh]);

  const createdAt = current.status.ticket?.created_at;
  useEffect(() => {
    if (!queued || !createdAt) {
      setWaitingSeconds(0);
      return;
    }
    const tick = () => {
      const elapsed = Math.floor((Date.now() - Date.parse(createdAt)) / 1000);
      setWaitingSeconds(Number.isFinite(elapsed) ? Math.max(0, elapsed) : 0);
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [queued, createdAt, scope]);

  const start = useCallback(
    async (size?: number) => {
      if (!scope.active || !scope.token || mutation.current) return;
      mutation.current = scope;
      scope.revision += 1;
      setBusy(true);
      scope.seenQueue = true;
      scope.resumeOnly = false;
      scope.navigated = null;
      update((previous) => ({ ...previous, pending: true, error: "" }));
      try {
        const result = await queueMatch(scope.token, scope.game, size);
        if (!scope.active) return;
        if (result.ticket.game_type !== scope.game)
          throw new Error("Ticket de jeu incompatible.");
        update((previous) => ({
          ...previous,
          status: { ...previous.status, ticket: result.ticket },
        }));
        void trackEvent("matchmaking_started", {
          game_type: scope.game,
          metadata: { source: "lobby" },
        });
        acceptTicket(result.ticket, true);
      } catch (reason) {
        if (!scope.active) return;
        scope.seenQueue = false;
        setMatchError(reason instanceof Error ? reason.message : fallbackError);
        void trackEvent("matchmaking_failed", {
          game_type: scope.game,
          metadata: { source: "lobby" },
        });
      } finally {
        if (mutation.current === scope) mutation.current = null;
        setBusy(false);
        update((previous) => ({ ...previous, pending: false }));
      }
    },
    [scope, update, acceptTicket, setMatchError, fallbackError],
  );

  const cancelSearch = useCallback(async () => {
    const ticket = current.status.ticket;
    if (!scope.active || !scope.token || !ticket || mutation.current) return;
    mutation.current = scope;
    scope.revision += 1;
    scope.seenQueue = false;
    scope.resumeOnly = true;
    setBusy(true);
    try {
      const result = await cancelMatch(scope.token, ticket.ticket_id);
      if (!scope.active) return;
      if (
        result.ticket.ticket_id !== ticket.ticket_id ||
        result.ticket.game_type !== scope.game
      )
        throw new Error("Ticket de jeu incompatible.");
      const matched = result.ticket.status === "matched";
      update((previous) => ({
        ...previous,
        status: { ...previous.status, ticket: matched ? result.ticket : null },
        error: matched
          ? "La partie a été trouvée avant l'annulation. Rejoignez-la ci-dessous."
          : "",
      }));
      if (!matched)
        void trackEvent("matchmaking_cancelled", { game_type: scope.game });
    } catch (reason) {
      setMatchError(reason instanceof Error ? reason.message : fallbackError);
    } finally {
      if (mutation.current === scope) mutation.current = null;
      setBusy(false);
    }
  }, [scope, current.status.ticket, update, setMatchError, fallbackError]);

  return {
    matchStatus: current.status,
    matchError: current.error,
    setMatchError,
    queuePending: busy || current.pending,
    waitingSeconds: queued ? waitingSeconds : 0,
    start,
    cancelSearch,
  };
}
