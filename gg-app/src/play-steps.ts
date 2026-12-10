import type { Item } from "./transcript-item";

/**
 * Rows Play hides: a turn's tool blocks, which the working line acts out instead.
 * Everything the agent says stays, so a message never vanishes once shown.
 */
export function playHiddenSteps(items: readonly Item[]): ReadonlySet<number> {
  const hidden = new Set<number>();
  for (const item of items) if (item.kind === "tools") hidden.add(item.id);
  return hidden;
}
