import { useCallback, useEffect, useMemo, useState } from "react";
import { getTables, type GameTable } from "@services/games";

type Scope = {
  filter: string;
  accessToken: string | null;
  active: boolean;
  revision: number;
  request: AbortController | null;
};

type Snapshot = {
  scope: Scope;
  tables: GameTable[];
  loading: boolean;
  error: string;
  hasLoaded: boolean;
  stale: boolean;
};

const POLL_MS = 15000;

export function useLobbyTables(filter: string, accessToken: string | null) {
  const enabled = filter !== "tournaments";
  // Each filter and identity owns its results, even before effects run.
  const scope = useMemo<Scope>(
    () => ({ filter, accessToken, active: false, revision: 0, request: null }),
    [filter, accessToken],
  );
  const empty = useMemo<Snapshot>(
    () => ({
      scope,
      tables: [],
      loading: enabled,
      error: "",
      hasLoaded: false,
      stale: false,
    }),
    [scope, enabled],
  );
  const [snapshot, setSnapshot] = useState(empty);
  const current = snapshot.scope === scope ? snapshot : empty;

  const refresh = useCallback(
    async (foreground = true) => {
      if (!enabled || !scope.active || scope.request) return;
      if (
        !foreground &&
        (document.visibilityState !== "visible" || !navigator.onLine)
      )
        return;

      const controller = new AbortController();
      const revision = ++scope.revision;
      scope.request = controller;
      const valid = () =>
        scope.active &&
        scope.revision === revision &&
        !controller.signal.aborted;
      const update = (
        change: Partial<Snapshot> | ((previous: Snapshot) => Partial<Snapshot>),
      ) =>
        setSnapshot((previous) => {
          if (!valid()) return previous;
          const base = previous.scope === scope ? previous : empty;
          const next = typeof change === "function" ? change(base) : change;
          return { ...base, ...next };
        });

      if (foreground) update({ loading: true, error: "" });
      try {
        const payload = await getTables(
          scope.filter === "all" ? "Tous" : scope.filter,
          scope.accessToken || undefined,
          controller.signal,
        );
        update({
          tables: payload.results,
          error: "",
          loading: false,
          hasLoaded: true,
          stale: false,
        });
      } catch (reason) {
        // A background outage must not erase the last successful snapshot,
        // but must honestly flag previously loaded data as stale.
        if (foreground) {
          update((base) => ({
            error:
              reason instanceof Error
                ? reason.message
                : "Chargement impossible.",
            loading: false,
            stale: base.stale || base.hasLoaded,
          }));
        } else {
          update((base) => (base.hasLoaded ? { stale: true } : {}));
        }
      } finally {
        if (scope.request === controller) scope.request = null;
      }
    },
    [empty, enabled, scope],
  );

  useEffect(() => {
    if (!enabled) return;
    scope.active = true;
    const revision = ++scope.revision;
    // StrictMode's setup/cleanup replay happens before this microtask.
    void Promise.resolve().then(() => {
      if (scope.active && scope.revision === revision) void refresh();
    });
    const resume = () => void refresh(false);
    const timer = window.setInterval(resume, POLL_MS);
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("online", resume);
    return () => {
      scope.active = false;
      scope.revision += 1;
      scope.request?.abort();
      scope.request = null;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", resume);
    };
  }, [enabled, refresh, scope]);

  const updateTable = useCallback(
    (table: GameTable) => {
      if (!scope.active) return;
      // A response initiated before admission must not undo the server result.
      scope.revision += 1;
      scope.request?.abort();
      scope.request = null;
      setSnapshot((previous) =>
        previous.scope === scope
          ? {
              ...previous,
              loading: false,
              tables: previous.tables.map((item) =>
                item.id === table.id ? table : item,
              ),
            }
          : previous,
      );
    },
    [scope],
  );

  return {
    tables: current.tables,
    loading: current.loading,
    tableLoadError: current.error,
    hasLoadedTables: current.hasLoaded,
    tablesStale: current.stale,
    refresh,
    updateTable,
  };
}
