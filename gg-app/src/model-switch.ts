import { createContext } from "react";
import type { ModelOption } from "./agent";
import { nextId, type Item } from "./transcript-item";

/** The model list, for rows that name models (the switch line) without threading props. */
export const ModelNamesContext = createContext<readonly ModelOption[]>([]);

/**
 * Add a "Switched from X to Y" line. None before the first message; a switch
 * right after another one merges into it (first `from`, newest `to`), and one
 * that lands back where it started removes the line.
 */
export function addModelSwitch(items: Item[], from: string, to: string, id = nextId()): Item[] {
  if (!items.some((item) => item.kind === "user")) return items;
  const last = items[items.length - 1];
  if (last?.kind === "model_switch") {
    const rest = items.slice(0, -1);
    return last.from === to ? rest : [...rest, { ...last, to }];
  }
  if (from === to) return items;
  return [...items, { kind: "model_switch", id, from, to }];
}

/** Apply the same rules to restored history, so reopening shows what live did. */
export function mergeModelSwitches(items: readonly Item[]): Item[] {
  let out: Item[] = [];
  for (const item of items) {
    out =
      item.kind === "model_switch"
        ? addModelSwitch(out, item.from, item.to, item.id)
        : [...out, item];
  }
  return out;
}
