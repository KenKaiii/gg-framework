import type { SessionStatus } from "./agent";

const words: Record<SessionStatus, string[]> = {
  run: ["working", "running"],
  ask: ["waiting", "asking", "needs you"],
  plan: ["waiting", "needs you", "plan"],
  bad: ["failed"],
  stop: ["stopped"],
  ok: ["done", "completed"],
  limited: ["limited"],
  idle: ["idle"],
};
export function matchesSession(
  row: {
    title: string;
    status: SessionStatus;
    branch?: string;
    recordedBranch?: string;
    references?: number[];
    caption?: string;
  },
  q: string,
): boolean {
  if (!q) return true;
  if (/^#\d+$/.test(q))
    return (
      row.references?.includes(Number(q.slice(1))) ||
      [...row.title.matchAll(/#(\d+)\b/g)].some((m) => m[0] === q)
    );
  return (
    words[row.status]?.includes(q) ||
    [row.title, row.branch, row.recordedBranch, row.caption].some((s) =>
      s?.toLowerCase().includes(q),
    )
  );
}
