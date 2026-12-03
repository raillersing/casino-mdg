import { useCallback, useEffect, useMemo } from "react";
import { getTableAdmission } from "@services/games";
import { useWebSocket, type ConnectionState } from "@hooks/useWebSocket";

type Options = {
  socketUrl: string;
  tableId: string;
  gameType?: string;
  spectator: boolean;
  admissionToken: string;
  accessToken: string | null;
  closed: boolean;
  sequenceRef: { current: number };
  onMessage: (event: MessageEvent<string>) => void;
  onConnectionStateChange: (state: ConnectionState) => void;
};

export function useGameSocketSession({
  socketUrl,
  tableId,
  gameType,
  spectator,
  admissionToken,
  accessToken,
  closed,
  sequenceRef,
  onMessage,
  onConnectionStateChange,
}: Options) {
  // Admission cache belongs to one table, role and identity.
  const scope = useMemo(
    () => ({ tableId, spectator, accessToken, admissionToken, refreshed: "" }),
    [tableId, spectator, accessToken, admissionToken],
  );
  const enabled = Boolean(tableId && admissionToken && !closed);
  const getConnectionToken = useCallback(async () => {
    const ticket = scope.refreshed || scope.admissionToken;
    if (ticket) {
      try {
        const claims = JSON.parse(
          atob(ticket.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")),
        );
        if (!claims.exp || claims.exp > Date.now() / 1000 + 10) return ticket;
      } catch {
        // The engine remains the authority for token validity.
        return ticket;
      }
    }
    if (!scope.accessToken || !scope.tableId)
      throw new Error("Admission requise");
    const admission = await getTableAdmission(scope.tableId, scope.accessToken);
    scope.refreshed = admission.admission_token;
    return scope.refreshed;
  }, [scope]);

  const onOpen = useCallback(
    (socket: WebSocket) => {
      for (const type of ["join", "sync"] as const) {
        socket.send(
          JSON.stringify({
            type,
            table_id: tableId,
            ...(type === "join"
              ? {
                  payload: {
                    game_type: gameType || "poker",
                    role: spectator ? "spectator" : "player",
                  },
                }
              : {}),
            sequence: sequenceRef.current,
            timestamp: new Date().toISOString(),
          }),
        );
      }
    },
    [tableId, gameType, spectator, sequenceRef],
  );
  const session = useWebSocket(socketUrl, {
    enabled,
    token: admissionToken || undefined,
    connectionKey: scope,
    getConnectionToken,
    onOpen,
    onConnectionStateChange,
    onMessage,
  });
  const { send } = session;
  useEffect(() => {
    if (!enabled) return;
    const heartbeat = window.setInterval(() => {
      send({
        type: "heartbeat",
        table_id: tableId,
        sequence: sequenceRef.current,
        timestamp: new Date().toISOString(),
      });
    }, 15000);
    return () => window.clearInterval(heartbeat);
  }, [enabled, tableId, send, sequenceRef]);

  return session;
}
