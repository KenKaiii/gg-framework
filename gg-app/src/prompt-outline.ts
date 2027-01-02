import { stripKenLine } from "./goal-ken-talk";
import type { Item } from "./transcript-item";

export interface PromptEntry {
  id: number;
  label: string;
  reply: string;
}

function excerpt(text: string): string {
  const line = text.slice(0, 500).replace(/\s+/g, " ").trim();
  return line.length > 125 ? `${line.slice(0, 124)}…` : line;
}

export function promptLabel(item: Extract<Item, { kind: "user" }>): string {
  if (item.queued || item.play || item.prAnswer?.answer === "ship") return "";
  if (item.kenSent) return "Sent to GG Coder";
  if (item.label) return excerpt(item.label);
  if (item.command) return item.text.match(/^\s*(\/[^\s]+)/)?.[1] ?? "Command";
  return (
    excerpt(item.text) ||
    (item.images?.length ? "Attached image" : "") ||
    item.attachments?.[0]?.name ||
    item.files?.[0] ||
    item.skills?.[0] ||
    ""
  );
}

export function promptOutline(items: readonly Item[], hidden: ReadonlySet<number>): PromptEntry[] {
  const prompts: PromptEntry[] = [];
  let last: PromptEntry | undefined;
  for (const item of items) {
    if (item.kind === "user") {
      last = undefined;
      if (hidden.has(item.id)) continue;
      const label = promptLabel(item);
      if (label) {
        last = { id: item.id, label, reply: "" };
        prompts.push(last);
      }
    } else if (
      last &&
      !last.reply &&
      !hidden.has(item.id) &&
      (item.kind === "assistant" || item.kind === "ken")
    ) {
      last.reply = excerpt(
        stripKenLine(item.text.slice(0, 500)).replace(/\[DONE:\d+\]|\*\*|`/gi, ""),
      );
    }
  }
  return prompts;
}

// Between two prompts, a reply taller than the viewport still belongs to the one above.
export function visiblePrompt(
  rows: readonly Element[],
  top: number,
  bottom: number,
): number | undefined {
  let lo = 0,
    hi = rows.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (rows[mid].getBoundingClientRect().bottom <= top) lo = mid + 1;
    else hi = mid;
  }
  const row = rows[lo];
  const visible = row && row.getBoundingClientRect().top < bottom ? row : rows[lo - 1];
  return visible ? Number(visible.getAttribute("data-prompt-id")) : undefined;
}

export function rangeStart(length: number, capacity: number, center: number) {
  return Math.max(0, Math.min(length - capacity, center - Math.floor(capacity / 2)));
}
