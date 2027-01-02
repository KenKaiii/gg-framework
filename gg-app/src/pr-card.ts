import type { PrCardData, PrRef, PrStatus } from "@kenkaiiii/gg-protocol";
import type { Item } from "./transcript-item";

/** "owner/repo#N", as the card and its replies name a PR. */
export const prLabel = (pr: PrRef): string => `${pr.owner}/${pr.repo}#${pr.number}`;

/** The fixed replies the card's buttons send; a restored card reads its answer back from them. */
export const shipReply = (pr: PrRef): string => `Ship it: merge ${prLabel(pr)}.`;
export const changesReply = (pr: PrRef): string => `Changes for ${prLabel(pr)}: `;

/** Pure: what a later user message said to this card, if it was one of its replies. */
export function prAnswerFrom(pr: PrRef, text: string): "ship" | "changes" | undefined {
  if (text.startsWith(shipReply(pr))) return "ship";
  if (text.startsWith(changesReply(pr))) return "changes";
  return undefined;
}

type PrCardItem = Extract<Item, { kind: "pr_card" }>;

/** Pure: add cards at the end; the same PR again replaces its older card. */
export function withPrCards(items: readonly Item[], cards: readonly PrCardItem[]): Item[] {
  if (cards.length === 0) return items as Item[];
  const urls = new Set(cards.map((c) => c.pr.url));
  return [...items.filter((it) => it.kind !== "pr_card" || !urls.has(it.pr.url)), ...cards];
}

/** Pure: only the newest card per PR survives (a restored session can hold several). */
export function latestPrCards(items: readonly Item[]): Item[] {
  const last = new Map<string, number>();
  for (const it of items) if (it.kind === "pr_card") last.set(it.pr.url, it.id);
  return items.filter((it) => it.kind !== "pr_card" || last.get(it.pr.url) === it.id);
}

/** Pure: a card item from the sidecar's `pr_card` event or a restored row. */
export function prCardItem(data: PrCardData, id: number): PrCardItem {
  const { owner, repo, number, url, after } = data;
  return {
    kind: "pr_card",
    id,
    pr: { owner, repo, number, url },
    ...(after ? { after } : {}),
    ...(data.afterReply === true ? { afterReply: true } : {}),
  };
}

/**
 * Pure: each card's answer, from the first later user message that answered it:
 * the answer the card's button sent, else (older or queued sends) its fixed words.
 */
export function prCardAnswers(items: readonly Item[]): Map<number, "ship" | "changes"> {
  const answers = new Map<number, "ship" | "changes">();
  const open: PrCardItem[] = [];
  for (const it of items) {
    if (it.kind === "pr_card") open.push(it);
    if (it.kind !== "user" || it.queued) continue;
    for (const card of open) {
      if (answers.has(card.id)) continue;
      const answer = it.prAnswer
        ? it.prAnswer.url === card.pr.url
          ? it.prAnswer.answer
          : undefined
        : prAnswerFrom(card.pr, it.text);
      if (answer) answers.set(card.id, answer);
    }
  }
  return answers;
}

const SETTLED_KEY = "gg-pr-settled";
const known = new Map<string, PrStatus>();
let loaded = false;

function loadSettled(): void {
  if (loaded) return;
  loaded = true;
  try {
    const raw = JSON.parse(localStorage.getItem(SETTLED_KEY) ?? "{}") as Record<string, PrStatus>;
    for (const [url, st] of Object.entries(raw)) {
      if (st && (st.state === "MERGED" || st.state === "CLOSED")) known.set(url, st);
    }
  } catch {
    // A corrupt entry only costs one GitHub read.
  }
}

/** The last status read for this PR, so a remounted card opens in its real state. */
export function knownPrStatus(url: string): PrStatus | null {
  loadSettled();
  return known.get(url) ?? null;
}

/** Remember a PR's status; merged and closed are final, so they outlive a restart. */
export function rememberPrStatus(url: string, status: PrStatus): PrStatus {
  loadSettled();
  // An older in-flight GitHub lookup cannot undo a confirmed merge.
  const previous = known.get(url);
  if (previous?.state === "MERGED" && status.state !== "MERGED") {
    if (previous.title || !status.title) return previous;
    status = { ...status, state: "MERGED" };
  }
  known.set(url, status);
  if (status.state === "OPEN") return status;
  try {
    const settled: Record<string, PrStatus> = {};
    for (const [u, st] of known) if (st.state !== "OPEN") settled[u] = st;
    localStorage.setItem(SETTLED_KEY, JSON.stringify(settled));
  } catch {
    // Storage full or blocked: the in-memory copy still covers this run.
  }
  return status;
}

/** Test seam: forget every remembered status. */
export function resetPrStatusCache(): void {
  known.clear();
  loaded = false;
}
