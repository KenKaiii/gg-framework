import type { Item } from "./transcript-item";

/**
 * Rows Play hides: a turn's working steps. In each unbroken run of narration and
 * tool blocks, every row up to its last tool block; the text after it is the
 * reply and stays. Anything else (you, a delivered message, an image, a
 * question, an error) ends the run. The working line shows the steps instead.
 */
export function playHiddenSteps(items: readonly Item[]): ReadonlySet<number> {
  const hidden = new Set<number>();
  let run: Item[] = [];
  const flush = (): void => {
    let last = -1;
    for (let i = run.length - 1; i >= 0; i--) {
      if (run[i]!.kind === "tools") {
        last = i;
        break;
      }
    }
    for (let i = 0; i <= last; i++) hidden.add(run[i]!.id);
    run = [];
  };
  for (const item of items) {
    if (item.kind === "assistant" || item.kind === "tools") run.push(item);
    else flush();
  }
  flush();
  return hidden;
}
