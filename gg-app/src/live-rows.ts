import type { Item } from "./App";
import type { LiveTextStore } from "./live-text";

/**
 * A session's loaded transcript plus what streamed into the view it replaces and isn't saved yet:
 * a reply still arriving (saved when its turn ends), tool calls the model started this turn, and
 * a compaction under way. Without these, a window that loaded mid-run lost rows the live stream
 * had already shown, and their later events had nothing to update. A finished block (its run
 * ended) is saved even when the loaded transcript lacks it: a compaction left it out, so
 * re-adding it piled old runs' tool blocks, without their text, at the bottom.
 */
export function withLiveRows(
  loaded: Item[],
  shown: readonly Item[],
  store: Pick<LiveTextStore, "get">,
): Item[] {
  const saved = new Set<string>();
  for (const item of loaded)
    if (item.kind === "tools") for (const tool of item.tools) saved.add(tool.toolCallId);
  const last = loaded[loaded.length - 1];
  const kept: Item[] = [];
  for (const item of shown) {
    if (item.kind === "tools") {
      if (item.endedAt !== undefined) continue;
      const tools = item.tools.filter((tool) => !saved.has(tool.toolCallId));
      if (tools.length > 0)
        kept.push(tools.length === item.tools.length ? item : { ...item, tools });
    } else if (item.kind === "compaction") {
      if (item.status === "running") kept.push(item);
    } else if (item.kind === "assistant" || item.kind === "ken") {
      const text = store.get(item.id);
      if (text === undefined) continue;
      // Its turn ended before the load: it's saved already.
      if (last?.kind === item.kind && last.text.endsWith(text)) continue;
      kept.push(item);
    }
  }
  return kept.length > 0 ? [...loaded, ...kept] : loaded;
}

// What a row shows, apart from its id: a reloaded transcript gives every row a new one.
function rowShape(item: Item): string {
  switch (item.kind) {
    case "tools":
      return `tools:${item.tools.map((t) => `${t.toolCallId}/${t.status}/${t.isError ? 1 : 0}`).join(",")}`;
    case "assistant":
    case "ken":
    case "info":
      return `${item.kind}:${item.text}`;
    case "user":
      return `user:${item.text}:${item.images?.length ?? 0}:${item.queued ? 1 : 0}`;
    default:
      return JSON.stringify({ ...item, id: 0 });
  }
}

/**
 * The loaded transcript, keeping the shown rows it starts with: rows that look the same keep the
 * object (and id, so React's key) already on screen, so a remembered view that the fresh load
 * matches doesn't redraw. Returns `shown` itself when nothing differs.
 */
export function keepShownRows(loaded: Item[], shown: readonly Item[]): Item[] {
  let same = 0;
  while (
    same < loaded.length &&
    same < shown.length &&
    (loaded[same] === shown[same] || rowShape(loaded[same]) === rowShape(shown[same]))
  )
    same++;
  if (same === 0) return loaded;
  if (same === loaded.length && same === shown.length) return shown as Item[];
  return [...shown.slice(0, same), ...loaded.slice(same)];
}
