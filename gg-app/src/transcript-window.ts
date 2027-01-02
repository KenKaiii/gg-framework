import type { Item } from "./transcript-item";

/**
 * Which slice of a long conversation the transcript keeps mounted.
 *
 * Every mounted row costs memory and layout (markdown, code blocks, images),
 * so the transcript renders only your last {@link TURN_PAGE} turns and loads
 * earlier ones a page at a time as you scroll toward the top. A "turn" starts
 * at one of your messages and runs up to the next, so a page never cuts a
 * reply in half.
 *
 * Pure functions over the item list so the rules are testable without layout
 * (`transcript-window.test.ts`); App owns the scroll handling.
 */

/** Turns shown on open, and added by each load of older history. */
export const TURN_PAGE = 20;

/** The item fields the window rules read. */
export interface WindowItem {
  readonly id: number;
  readonly kind: string;
}

/**
 * Index of the first item in the window holding the last `turns` turns
 * counted back from `end` (exclusive). 0 when there are no more turns than
 * that, so a short chat renders whole.
 */
export function turnStartIndex(
  items: readonly WindowItem[],
  turns: number,
  end: number = items.length,
): number {
  let seen = 0;
  for (let i = end - 1; i >= 0; i--) {
    if (items[i]?.kind !== "user") continue;
    seen += 1;
    if (seen === turns) {
      // Anything before the oldest turn in range belongs to an older turn.
      return i;
    }
  }
  return 0;
}

/**
 * Where the mounted slice starts. `startId` null means "follow the newest
 * {@link TURN_PAGE} turns"; otherwise the slice starts at that item, so rows
 * the reader is looking at never shift when new turns arrive below. An id that
 * is no longer in the list (a new session hydrated) falls back to the default.
 */
export function windowStartIndex(items: readonly WindowItem[], startId: number | null): number {
  const latest = turnStartIndex(items, TURN_PAGE);
  if (startId === null) return latest;
  const index = items.findIndex((item) => item.id === startId);
  return index < 0 ? latest : Math.min(index, latest);
}

/** Id of the item that starts the window one page of turns earlier. */
export function earlierStartId(items: readonly WindowItem[], start: number): number | null {
  if (start <= 0) return null;
  return items[turnStartIndex(items, TURN_PAGE, start)]?.id ?? null;
}

// Row ids only live until the next history read. Retain fingerprints, not message bodies.
interface RowMark {
  id: number;
  key: string;
  occurrence: number;
  before?: string;
  after?: string;
  turn?: string;
}

export interface ReadingBookmark {
  before?: number;
  row: RowMark;
  start: RowMark;
  seen: RowMark;
  nearby: RowMark[];
  offset: number;
  part: number;
}

function signature(item: Item): string {
  const body = "text" in item ? item.text : item.kind === "tools" ? item.tools[0]?.toolCallId : "";
  const image = item.kind === "user" ? item.images?.[0] : undefined;
  let hash = 0;
  for (const text of [body, image?.slice(-128)]) {
    if (!text) continue;
    for (let i = 0; i < text.length; i++) hash = (Math.imul(31, hash) + text.charCodeAt(i)) | 0;
  }
  return `${item.kind}:${"at" in item ? (item.at ?? "") : ""}:${body?.length}:${hash}`;
}

function rowMarks(items: readonly Item[]): RowMark[] {
  const keys = items.map(signature);
  const counts = new Map<string, number>();
  let turn: string | undefined;
  return items.map(({ id, kind }, index) => {
    const key = keys[index];
    if (kind === "user") turn = key;
    const occurrence = counts.get(key) ?? 0;
    counts.set(key, occurrence + 1);
    return { id, key, occurrence, before: keys[index - 1], after: keys[index + 1], turn };
  });
}

export function bookmark(
  items: readonly Item[],
  start: number,
  seenId: number | null,
  anchor: { id: number; offset: number; part: number },
): ReadingBookmark | null {
  const index = items.findIndex((it) => it.id === anchor.id);
  if (index < 0) return null;
  const marks = rowMarks(items);
  const nearby: RowMark[] = [];
  for (let d = 0; d < items.length && nearby.length < 8; d++) {
    for (const i of d ? [index - d, index + d] : [index]) {
      if (items[i]?.kind === "user") nearby.push(marks[i]);
    }
  }
  return {
    row: marks[index],
    start: marks[start],
    seen: marks.find((m) => m.id === seenId) ?? marks[marks.length - 1],
    nearby,
    offset: anchor.offset,
    part: anchor.part,
  };
}

export function resolveBookmark(items: readonly Item[], place: ReadingBookmark) {
  let marks: RowMark[] | undefined;
  function find(mark: RowMark): number {
    const retained = items.findIndex((it) => it.id === mark.id);
    if (retained >= 0) return retained;
    marks ??= rowMarks(items);
    let best = -1;
    let score = -1;
    marks.forEach((candidate, i) => {
      if (candidate.key !== mark.key) return;
      const points =
        Number(candidate.occurrence === mark.occurrence) +
        2 * Number(!!mark.before && mark.before === candidate.before) +
        2 * Number(!!mark.after && mark.after === candidate.after) +
        3 * Number(!!mark.turn && mark.turn === candidate.turn);
      if (points > score) {
        best = i;
        score = points;
      }
    });
    return best;
  }
  const exact = find(place.row);
  let target = exact;
  for (const turn of place.nearby) {
    if (target >= 0) break;
    target = find(turn);
  }
  if (target < 0) return null;
  const page = find(place.start);
  const start = page >= 0 && page <= target ? page : turnStartIndex(items, 1, target + 1);
  return {
    id: items[target].id,
    start: items[start].id,
    seen: items[find(place.seen)]?.id ?? items[items.length - 1].id,
    offset: exact < 0 ? 0 : place.offset,
    part: exact < 0 ? 0 : place.part,
  };
}
