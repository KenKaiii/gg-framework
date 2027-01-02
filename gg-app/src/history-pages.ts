import { listHistory, type HistoryEntry, type TranscriptPage } from "./agent";
import { earlierIds, type Item } from "./transcript-item";
import { withNewerAgents } from "./subagent-groups";
import type { ReadingBookmark } from "./transcript-window";

// The transcript cache owns the rows. Its eviction also releases these page boundaries.
const pagesByStart = new WeakMap<Item, { end: number; before?: number; prompts: string[] }>();

export function rememberPage(
  first: Item,
  end: number,
  before: number | undefined,
  prompts: string[],
) {
  pagesByStart.set(first, { end, before, prompts });
}

export function cachedPrefix(rows: readonly Item[], latest: TranscriptPage, target?: number) {
  if (target === undefined || latest.before === undefined || !rows.length) return;
  const first = pagesByStart.get(rows[0]);
  if (!first || (first.before ?? 0) !== target) return;
  let end = first.end;
  const prompts = [...first.prompts];
  for (let i = 1; i < rows.length; i++) {
    if (end === latest.before && rows[i].id > 0)
      return { items: rows.slice(0, i), prompts, before: first.before };
    const page = pagesByStart.get(rows[i]);
    if (!page) continue;
    if (page.before !== end) return;
    end = page.end;
    prompts.push(...page.prompts);
  }
}

// A saved reading position can be above the latest page. Only fetch back to its boundary.
export async function historyToBookmark(
  latest: TranscriptPage,
  target: number | undefined,
  current: () => boolean,
): Promise<TranscriptPage> {
  if (target === undefined || latest.before === undefined || latest.before <= target) return latest;
  const pages = [latest.history];
  let before: number | undefined = latest.before;
  while (before !== undefined && before > target && current()) {
    const page = await listHistory(before);
    if (!page.history.length) break;
    pages.push(page.history);
    before = page.before;
  }
  return { history: pages.reverse().flat(), before };
}

// Live updates can introduce a worker before we fetch its original delegation.
export function prependRows(earlier: Item[], current: Item[]): Item[] {
  const restored = new Set<string>();
  for (const item of earlier)
    if (item.kind === "subagent_group")
      for (const agent of item.agents) restored.add(agent.toolCallId);
  if (!restored.size) return [...earlier, ...current];
  const rows = [...withNewerAgents(earlier, current)];
  for (const item of current) {
    if (item.kind !== "subagent_group") rows.push(item);
    else {
      const agents = item.agents.filter((agent) => !restored.has(agent.toolCallId));
      if (agents.length === item.agents.length) rows.push(item);
      else if (agents.length) rows.push({ ...item, agents });
    }
  }
  return rows;
}

export function earlierPage(
  page: TranscriptPage,
  end: number,
  firstPrompt: string | undefined,
  convert: (history: HistoryEntry[], next: () => number) => Item[],
  recall: (history: HistoryEntry[]) => string[],
) {
  const rows = convert(page.history, earlierIds(page.history.length));
  const prompts = recall(page.history);
  if (prompts[prompts.length - 1] === firstPrompt) prompts.pop();
  if (rows.length) rememberPage(rows[0], end, page.before, prompts);
  return { rows, prompts };
}

export async function restoreBookmark(
  latest: TranscriptPage,
  place: ReadingBookmark,
  cached: readonly Item[],
  current: () => boolean,
) {
  const prefix = cached.some((item) => item.id === place.row.id)
    ? cachedPrefix(cached, latest, place.before)
    : undefined;
  const page = prefix
    ? { history: latest.history, before: prefix.before }
    : await historyToBookmark(latest, place.before, current);
  return { ...page, prefix };
}
