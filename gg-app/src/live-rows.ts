import type { Item } from "./App";
import type { LiveTextStore } from "./live-text";

/**
 * A session's loaded transcript plus what streamed into the view it replaces and isn't saved yet:
 * a reply still arriving (saved when its turn ends), tool calls the model started this turn, and
 * a compaction under way. Without these, a window that loaded mid-run lost rows the live stream
 * had already shown, and their later events had nothing to update.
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
