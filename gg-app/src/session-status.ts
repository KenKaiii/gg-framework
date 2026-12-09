import type { SessionStatus } from "./agent";

/** A question or a plan waits on the user. */
export function needsYou(status: SessionStatus | null | undefined): boolean {
  return status === "ask" || status === "plan";
}

/** Working, or held up on the user: the session isn't finished. */
export function isWorking(status: SessionStatus | null | undefined): boolean {
  return status === "run" || needsYou(status);
}

// Zeron's urgency: an answer it waits on, then a limit it hit, then a plan to read.
const TILE_ORDER = ["ask", "limited", "plan"] as const;

/** The project tile's mark: its most urgent session that needs you or hit a limit; null when none does. */
export function tileStatus(statuses: Iterable<SessionStatus>): (typeof TILE_ORDER)[number] | null {
  const seen = new Set(statuses);
  return TILE_ORDER.find((s) => seen.has(s)) ?? null;
}
