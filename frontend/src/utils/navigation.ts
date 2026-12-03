export function sanitizeNextPath(raw: string | null | undefined): string {
  if (!raw) return "/";
  const trimmed = raw.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.includes("\\") ||
    /[\r\n]/.test(trimmed)
  ) {
    return "/";
  }
  try {
    const parsed = new URL(trimmed, "http://local");
    if (parsed.origin !== "http://local") return "/";
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return "/";
  }
}

export function buildAuthPath(nextPath: string): string {
  const safe = sanitizeNextPath(nextPath);
  return safe === "/" ? "/auth" : `/auth?next=${encodeURIComponent(safe)}`;
}

export function buildTermsPath(nextPath: string): string {
  const safe = sanitizeNextPath(nextPath);
  return safe === "/" ? "/terms" : `/terms?next=${encodeURIComponent(safe)}`;
}

export function requiresServerSession(nextPath: string): boolean {
  const safe = sanitizeNextPath(nextPath);
  try {
    const parsed = new URL(safe, "http://local");
    const pathname = parsed.pathname;
    const action = parsed.searchParams.get("action");
    if (
      pathname.startsWith("/wallet") ||
      pathname.startsWith("/game/") ||
      pathname.startsWith("/mes-parties") ||
      pathname.startsWith("/profile") ||
      pathname.startsWith("/clubs") ||
      pathname.startsWith("/backoffice")
    ) {
      return true;
    }
    if (pathname === "/lobby" || pathname.startsWith("/lobby/")) {
      return (
        action === "join-private" ||
        action === "create" ||
        action === "matchmaking" ||
        Boolean(parsed.searchParams.get("join")) ||
        parsed.searchParams.get("filter") === "tournaments"
      );
    }
    return false;
  } catch {
    return true;
  }
}
