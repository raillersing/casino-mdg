import { afterEach, describe, expect, it, vi } from "vitest";
import { trackEvent } from "@services/analytics";

describe("trackEvent isolation", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("does not reject when browser storage is denied", async () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("Storage denied");
      },
    });
    const fetchMock = vi.spyOn(globalThis, "fetch");
    await expect(trackEvent("game_selected")).resolves.toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not reject when network telemetry fails", async () => {
    vi.stubGlobal("localStorage", {
      getItem: () => "existing-id",
    });
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(new Error("Network unavailable"));
    await expect(
      trackEvent("game_selected", { game_type: "ludo" }),
    ).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("retains the existing event contract with available storage", async () => {
    const values = new Map<string, string>([
      ["mdg_access_token", "test-token"],
    ]);
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    });
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(null, { status: 202 }));
    await trackEvent("game_selected", { game_type: "ludo" });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/analytics/events/",
      expect.objectContaining({
        method: "POST",
        keepalive: true,
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer test-token",
        },
      }),
    );
    const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(body).toMatchObject({
      event_name: "game_selected",
      game_type: "ludo",
      anonymous_id: values.get("mdg_analytics_anonymous_id"),
      session_id: values.get("mdg_analytics_session_id"),
    });
    expect(body.event_id).toEqual(expect.any(String));
  });
});
