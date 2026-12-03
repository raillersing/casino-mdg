import { useCallback, useEffect, useMemo } from "react";
import { getTableAdmission } from "@services/games";
import { useWebSocket, type ConnectionState } from "@hooks/useWebSocket";

type Options = {
  socketUrl: string;
  tableId: string;
  gameType?: string;
  spectator: boolean;
  userId: string;
  admissionToken: string;
  accessToken: string | null;
  closed: boolean;
  sequenceRef: { current: number };
  isAdmissionValidForTable: (ticket: string, targetTableId?: string) => boolean;
  onMessage: (event: MessageEvent<string>) => void;
  onConnectionStateChange: (state: ConnectionState) => void;
};

export function useGameSocketSession({
  socketUrl,
  tableId,
  gameType,
  spectator,
  userId,
  admissionToken,
  accessToken,
  closed,
  sequenceRef,
  isAdmissionValidForTable,
  onMessage,
  onConnectionStateChange,
}: Options) {
  // Token rotation must not reconnect an otherwise unchanged game session.
  const connectionKey = JSON.stringify([tableId, spectator, userId]);
  const scope = useMemo(
    () => ({
      tableId,
      accessToken,
      admissionToken,
      connectionKey,
      refreshed: "",
    }),
    [tableId, accessToken, admissionToken, connectionKey],
  );
  const enabled = Boolean(tableId && admissionToken && !closed);
  const getConnectionToken = useCallback(async () => {
    const ticket = scope.refreshed || scope.admissionToken;
    if (isAdmissionValidForTable(ticket, scope.tableId || undefined))
      return ticket;
    if (!scope.accessToken || !scope.tableId)
      throw new Error("Admission requise");
    const admission = await getTableAdmission(scope.tableId, scope.accessToken);
    scope.refreshed = admission.admission_token;
    return scope.refreshed;
  }, [scope, isAdmissionValidForTable]);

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
    connectionKey: scope.connectionKey,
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
