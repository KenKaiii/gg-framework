import { savedOrder, useSavedOrder, type SavedOrder } from "./saved-order";
import { placed } from "./session-marks";

// The order you dragged a sidebar list into: each list's sections (Home's modes;
// Code's Now, Pinned, your sections, Projects and Quiet; a mode's Pinned, sections
// and list), and Code's projects.
const stores = new Map<string, SavedOrder>();
function storeFor(list: string): SavedOrder {
  let store = stores.get(list);
  if (!store) {
    store = savedOrder(`gg.sidebar.order.${list}`);
    stores.set(list, store);
  }
  return store;
}

export function useListOrder(list: string): readonly string[] {
  return useSavedOrder(storeFor(list));
}

/**
 * Pure: the keys in `known` (their usual order) as you arranged them. One you
 * never moved (a new section or project) keeps its place after the one it usually follows.
 */
export function arrangeList(known: readonly string[], saved: readonly string[]): string[] {
  if (saved.length === 0) return [...known];
  const knownSet = new Set(known);
  const out = [...new Set(saved)].filter((key) => knownSet.has(key));
  const placedSet = new Set(out);
  known.forEach((key, i) => {
    if (placedSet.has(key)) return;
    let at = 0;
    for (let j = i - 1; j >= 0; j--) {
      if (!placedSet.has(known[j]!)) continue;
      at = out.indexOf(known[j]!) + 1;
      break;
    }
    out.splice(at, 0, key);
    placedSet.add(key);
  });
  return out;
}

/** Move `key` next to `target` in `list`, whose keys are `known` in their usual order. */
export function moveInList(
  list: string,
  known: readonly string[],
  key: string,
  target: string,
  after: boolean,
): void {
  const store = storeFor(list);
  store.write(placed(arrangeList(known, store.current()), key, target, after));
}
