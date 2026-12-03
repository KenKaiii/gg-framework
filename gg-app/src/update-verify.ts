/** localStorage key: the version an install relaunched into, until it's running. */
export const UPDATE_PENDING_KEY = "gg-update-pending";

type KV = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** True when dotted version `a` is older than `b` ("0.128.0" < "0.133.0"). */
export function isOlderVersion(a: string, b: string): boolean {
  const pa = a.split(/[.+-]/).map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.split(/[.+-]/).map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d < 0;
  }
  return false;
}

/** Remember the version an install is about to relaunch into. */
export function recordPendingUpdate(storage: KV | null, version: string): void {
  try {
    storage?.setItem(UPDATE_PENDING_KEY, JSON.stringify({ version }));
  } catch {
    // Best-effort: without it a failed install just isn't flagged.
  }
}

/**
 * The version an install promised but the relaunched app isn't running, else
 * null. A landed update clears the record; a failed one keeps it, so every
 * window (and every later launch) still says so until the app is updated.
 */
export function unappliedUpdate(storage: KV | null, running: string): string | null {
  let version: unknown;
  try {
    const raw = storage?.getItem(UPDATE_PENDING_KEY);
    if (!raw) return null;
    version = (JSON.parse(raw) as { version?: unknown } | null)?.version;
  } catch {
    version = undefined;
  }
  if (typeof version === "string" && isOlderVersion(running, version)) return version;
  try {
    storage?.removeItem(UPDATE_PENDING_KEY);
  } catch {
    // Best-effort.
  }
  return null;
}
