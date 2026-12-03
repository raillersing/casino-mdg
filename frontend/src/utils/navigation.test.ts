import { describe, expect, it } from "vitest";
import {
  buildAuthPath,
  buildTermsPath,
  requiresServerSession,
  sanitizeNextPath,
} from "./navigation";

describe("navigation next-path safety", () => {
  it("preserves safe internal paths with query params", () => {
    expect(sanitizeNextPath("/lobby/domino?action=join-private")).toBe(
      "/lobby/domino?action=join-private",
    );
    expect(sanitizeNextPath("/wallet")).toBe("/wallet");
  });

  it("rejects external, protocol-relative, and malformed targets", () => {
    expect(sanitizeNextPath("https://evil.example/steal")).toBe("/");
    expect(sanitizeNextPath("//evil.example/steal")).toBe("/");
    expect(sanitizeNextPath("/\\evil.example")).toBe("/");
    expect(sanitizeNextPath("javascript:alert(1)")).toBe("/");
    expect(sanitizeNextPath("")).toBe("/");
    expect(sanitizeNextPath(null)).toBe("/");
  });

  it("builds round-trip auth/terms URLs while preserving next context", () => {
    expect(buildTermsPath("/lobby/belote?action=create")).toBe(
      "/terms?next=%2Flobby%2Fbelote%3Faction%3Dcreate",
    );
    expect(buildAuthPath("/lobby/belote?action=create")).toBe(
      "/auth?next=%2Flobby%2Fbelote%3Faction%3Dcreate",
    );
    expect(buildTermsPath("/")).toBe("/terms");
    expect(buildAuthPath("//evil.example")).toBe("/auth");
  });

  it("identifies journeys that require a server-issued session", () => {
    expect(requiresServerSession("/lobby/domino?action=join-private")).toBe(
      true,
    );
    expect(requiresServerSession("/lobby/ludo?action=create")).toBe(true);
    expect(requiresServerSession("/lobby/belote?action=matchmaking")).toBe(
      true,
    );
    expect(requiresServerSession("/wallet")).toBe(true);
    expect(requiresServerSession("/game/ludo/TABLE-1")).toBe(true);
    expect(requiresServerSession("/")).toBe(false);
    expect(requiresServerSession("/games")).toBe(false);
  });
});
