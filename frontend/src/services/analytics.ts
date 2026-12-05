export type ProductEventName =
  | "activation_viewed"
  | "play_hub_viewed"
  | "test_games_opened"
  | "demo_started"
  | "bot_mode_selected"
  | "matchmaking_started"
  | "matchmaking_cancelled"
  | "matchmaking_timeout"
  | "human_match_found"
  | "bot_fallback_started"
  | "bot_simulation_started"
  | "bot_simulation_completed"
  | "demo_connected"
  | "test_game_played"
  | "first_game_completed"
  | "session_paused"
  | "game_error"
  | "invite_sent"
  | "invite_joined"
  | "reconnection_succeeded"
  | "heartbeat_latency"
  | "table_joined"
  // UX telemetry: click/attempt/success/state-received are distinct.
  | "game_selected"
  | "table_creation_started"
  | "table_created"
  | "table_creation_failed"
  | "table_join_attempted"
  | "table_join_failed"
  | "matchmaking_failed"
  | "engine_state_received";

type EventContext = {
  mode?: string;
  game_type?: string;
  metadata?: Record<string, unknown>;
};

function storedId(key: string) {
  const current = localStorage.getItem(key);
  if (current) return current;
  const value = crypto.randomUUID();
  localStorage.setItem(key, value);
  return value;
}

export async function trackEvent(
  eventName: ProductEventName,
  context: EventContext = {},
) {
  try {
    const token = localStorage.getItem("mdg_access_token");
    await fetch("/api/v1/analytics/events/", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        event_id: crypto.randomUUID(),
        event_name: eventName,
        anonymous_id: storedId("mdg_analytics_anonymous_id"),
        session_id: storedId("mdg_analytics_session_id"),
        ...context,
      }),
      keepalive: true,
    });
  } catch {
    // Analytics must never block a game or navigation journey.
  }
}
