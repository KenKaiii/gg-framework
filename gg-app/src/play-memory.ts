import type { PlayMemory, PlayMemoryKind, PlayMemorySnapshot } from "@kenkaiiii/gg-protocol";

const KINDS: ReadonlySet<string> = new Set<PlayMemoryKind>([
  "rule",
  "preference",
  "decision",
  "lesson",
  "fact",
]);
/** Kinds that age out unless the captain re-confirms them. */
const AGEING: ReadonlySet<PlayMemoryKind> = new Set(["decision", "lesson", "fact"]);
const STALE_DAYS = 30;
const DAY_MS = 86_400_000;

function parseEntry(value: unknown): PlayMemory | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  if (typeof v.id !== "string" || typeof v.text !== "string") return null;
  if (typeof v.kind !== "string" || !KINDS.has(v.kind)) return null;
  if (typeof v.createdAt !== "string" || typeof v.confirmedAt !== "string") return null;
  return {
    id: v.id,
    text: v.text,
    kind: v.kind as PlayMemoryKind,
    createdAt: v.createdAt,
    confirmedAt: v.confirmedAt,
    ...(typeof v.expiresAt === "string" ? { expiresAt: v.expiresAt } : {}),
  };
}

function parseList(value: unknown): PlayMemory[] | null {
  if (!Array.isArray(value)) return null;
  const out: PlayMemory[] = [];
  for (const item of value) {
    const entry = parseEntry(item);
    if (!entry) return null;
    out.push(entry);
  }
  return out;
}

/** A memory snapshot from the sidecar, or null when it isn't one. */
export function parsePlayMemorySnapshot(raw: unknown): PlayMemorySnapshot | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const channel = parseList(r.channel);
  const shared = parseList(r.shared);
  if (!channel || !shared) return null;
  if (typeof r.channelMax !== "number" || typeof r.sharedMax !== "number") return null;
  return { channel, shared, channelMax: r.channelMax, sharedMax: r.sharedMax };
}

/** An ageing entry unconfirmed for 30 days or more: the captain re-checks it before use. */
export function memoryNeedsCheck(m: PlayMemory, now: Date): boolean {
  return AGEING.has(m.kind) && now.getTime() - Date.parse(m.confirmedAt) >= STALE_DAYS * DAY_MS;
}

/** "today", "3d", "5w" or "4mo": how long since it was saved or confirmed. */
export function memoryAge(iso: string, now: Date): string {
  const days = Math.max(0, Math.floor((now.getTime() - Date.parse(iso)) / DAY_MS));
  if (days === 0) return "today";
  if (days < 14) return `${days}d`;
  if (days < 60) return `${Math.floor(days / 7)}w`;
  return `${Math.floor(days / 30)}mo`;
}
