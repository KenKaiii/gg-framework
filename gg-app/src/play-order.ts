import { savedOrder, useSavedOrder } from "./saved-order";
import { placed } from "./session-marks";

// The order you dragged Play's channels into, as Code's pins are kept.
const ORDER = savedOrder("gg.play.order");

export function usePlayOrder(): readonly string[] {
  return useSavedOrder(ORDER);
}

/** Pure: channels in the order you put them; ones you never moved follow, as they came. */
export function inPlayOrder<T extends { readonly id: string }>(
  channels: readonly T[],
  saved: readonly string[],
): T[] {
  const rank = (c: T): number => {
    const i = saved.indexOf(c.id);
    return i < 0 ? saved.length : i;
  };
  return channels
    .map((c, i) => ({ c, i }))
    .sort((a, b) => rank(a.c) - rank(b.c) || a.i - b.i)
    .map(({ c }) => c);
}

/** Move channel `id` next to `target` in the order shown (`shown`: every channel's id). */
export function movePlayChannel(
  shown: readonly string[],
  id: string,
  target: string,
  after: boolean,
): void {
  ORDER.write(placed(shown, id, target, after));
}
