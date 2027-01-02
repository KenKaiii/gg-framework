import type { QueuedMessage } from "./agent";
import type { Item } from "./transcript-item";

type QueueSnapshot = { count: number; messages: QueuedMessage[] } | null;

// A newer queue event owns membership, but only the resume snapshot carries media.
export function resumedQueue(
  snapshot: QueueSnapshot,
  before: QueueSnapshot,
  latest: QueueSnapshot,
): QueueSnapshot {
  if (before === latest || !latest) return snapshot;
  const media = new Map(snapshot?.messages.map((m) => [m.id, m]));
  return {
    count: latest.count,
    messages: latest.messages.map((m) => {
      const saved = media.get(m.id);
      if (!saved) return m;
      return { ...m, images: saved.images, attachments: saved.attachments };
    }),
  };
}

export function withQueuedRows(
  items: Item[],
  queue: readonly QueuedMessage[],
  nextId: () => number,
): Item[] {
  if (!queue.length) return items;
  const matches = matchQueue(items, queue);
  const positions = new Map(items.map((it, i) => [matches.get(it.id)?.id, i]));
  const rows = [...items];
  for (const m of queue) {
    const index = positions.get(m.id) ?? rows.length;
    const current = rows[index];
    const row =
      current?.kind === "user"
        ? current
        : { kind: "user" as const, id: nextId(), text: m.text, command: false, queued: true };
    const images = Array.isArray(m.images)
      ? m.images.filter((src) => typeof src === "string" && src.startsWith("data:image/"))
      : [];
    const attachments = Array.isArray(m.attachments)
      ? m.attachments.filter(
          (a) => typeof a?.name === "string" && (a.kind === "file" || a.kind === "video"),
        )
      : [];
    rows[index] = {
      ...row,
      queueId: m.id,
      ...editedText(row, m),
      ...(m.prAnswer ? { prAnswer: m.prAnswer } : {}),
      ...(images.length && !row.images?.length ? { images } : {}),
      ...(attachments.length && !row.attachments?.length ? { attachments } : {}),
    };
  }
  return rows;
}

/** A queued bubble's sidecar entry: its id and whether it waits for the next turn. */
export interface QueuedBubble {
  id: string;
  next: boolean;
  model?: string;
  modelError?: string;
}

// Bind optimistic rows in FIFO order once. Later edits and drains follow the id,
// even when two captions are identical or a later steering message drains first.
export function matchQueue(items: readonly Item[], queue: readonly QueuedMessage[]) {
  const matches = new Map<number, QueuedMessage>();
  if (!queue.length) return matches;
  const available = new Map(queue.map((m) => [m.id, m]));
  for (const it of items) {
    if (it.kind !== "user" || !it.queued || !it.queueId) continue;
    const m = available.get(it.queueId);
    if (m) matches.set(it.id, m);
    available.delete(it.queueId);
  }
  const byText = new Map<string, QueuedMessage[]>();
  for (const m of available.values()) {
    const same = byText.get(m.text);
    if (same) same.push(m);
    else byText.set(m.text, [m]);
  }
  for (const it of items) {
    if (it.kind !== "user" || !it.queued || it.queueId) continue;
    const m = byText.get(it.queueText ?? it.text)?.shift();
    if (m) matches.set(it.id, m);
  }
  return matches;
}

function editedText(row: Extract<Item, { kind: "user" }>, m: QueuedMessage) {
  if ((row.queueText ?? row.text) === m.text) return {};
  const suffix = row.queueText?.startsWith(row.text) ? row.queueText.slice(row.text.length) : "";
  const text = suffix && m.text.endsWith(suffix) ? m.text.slice(0, -suffix.length) : m.text;
  return { text, queueText: m.text, enhancements: undefined };
}

export function reconcileQueue(
  items: Item[],
  previous: QueuedMessage[],
  queue: QueuedMessage[],
  removed: Set<unknown>,
): Item[] {
  const before = matchQueue(items, previous);
  const pending = new Map(queue.map((m) => [m.id, m]));
  // A refreshed snapshot can replace a queue id without a new local bubble.
  const bound = new Set([...matchQueue(items, queue).values()].map((m) => m.id));
  const replacements = queue.filter((m) => !bound.has(m.id));
  const rows: Item[] = [];
  for (const it of items) {
    const old = before.get(it.id);
    if (it.kind !== "user" || !old) rows.push(it);
    else if (!removed.has(old.id)) {
      let m = pending.get(old.id);
      if (!m) {
        const index = replacements.findIndex((candidate) => candidate.text === old.text);
        if (index >= 0) m = replacements.splice(index, 1)[0];
      }
      if (!m) rows.push({ ...it, queued: false, promoted: true });
      else if (it.queueId === m.id && old.text === m.text) rows.push(it);
      else rows.push({ ...it, queueId: m.id, ...editedText(it, m) });
    }
  }
  const matches = matchQueue(rows, queue);
  return rows.map((it) => {
    const m = matches.get(it.id);
    return it.kind === "user" && m && !it.queueId ? { ...it, queueId: m.id } : it;
  });
}

export function queueIdsForBubbles(
  items: readonly Item[],
  queue: readonly QueuedMessage[],
): ReadonlyMap<number, QueuedBubble> {
  const ids = new Map<number, QueuedBubble>();
  for (const [id, m] of matchQueue(items, queue)) {
    if (!m.delivering)
      ids.set(id, {
        id: m.id,
        next: m.next === true,
        ...(typeof m.model === "string" ? { model: m.model } : {}),
        ...(typeof m.modelError === "string" ? { modelError: m.modelError } : {}),
      });
  }
  return ids;
}
