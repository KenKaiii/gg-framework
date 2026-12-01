import { PullRequestRecorder } from "@kenkaiiii/gg-engine/internal/core/pull-requests.js";
import type { PrAnswer, PrCardData, PrRef, PrStatus } from "@kenkaiiii/gg-protocol";
import { runGh, type GhRunner } from "./git-ship.js";

const PR_PARTS = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)$/;

/** Pure: a GitHub PR link as the card's owner/repo/number, or null for anything else. */
export function prRefFromUrl(url: string): PrRef | null {
  const match = PR_PARTS.exec(url);
  if (!match) return null;
  return { owner: match[1]!, repo: match[2]!, number: Number(match[3]), url };
}

/** Pure: a prompt's `meta.prAnswer`, when it names a real PR card answer. */
export function parsePrAnswer(raw: unknown): PrAnswer | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { url, answer } = raw as { url?: unknown; answer?: unknown };
  if (typeof url !== "string" || !prRefFromUrl(url)) return null;
  if (answer !== "ship" && answer !== "changes") return null;
  return { url, answer };
}

/**
 * The PR cards one window session owes the transcript: noted as the main agent,
 * its sub-agents and the ship key open PRs, then flushed once the run ends.
 */
export class PrCardQueue {
  private readonly recorder = new PullRequestRecorder();
  private readonly seenByAgent = new Map<string, Set<string>>();
  private queued: PrCardData[] = [];

  /** Queue a card; the same PR again keeps only its latest place and `after`. */
  note(url: string, after?: PrCardData["after"]): void {
    const ref = prRefFromUrl(url);
    if (!ref) return;
    this.queued = [...this.queued.filter((c) => c.url !== url), after ? { ...ref, after } : ref];
  }

  toolStart(toolCallId: unknown, name: unknown, args: unknown): void {
    this.recorder.start(toolCallId, name, args);
  }

  toolEnd(toolCallId: unknown, result: unknown, isError: unknown): void {
    const url = this.recorder.end(toolCallId, result, isError);
    if (url) this.note(url);
  }

  /**
   * A worker's snapshot: queue only the PRs this agent hadn't reported yet. A
   * worker first seen as recovered from an earlier run already had its cards.
   */
  noteAgent(agentId: string, urls: readonly string[] | undefined, recovered = false): void {
    if (!urls?.length) return;
    const firstSight = !this.seenByAgent.has(agentId);
    const seen = this.seenByAgent.get(agentId) ?? new Set<string>();
    this.seenByAgent.set(agentId, seen);
    for (const url of urls) {
      if (seen.has(url)) continue;
      seen.add(url);
      if (!(recovered && firstSight)) this.note(url);
    }
  }

  /** Drop cards not yet shown (the conversation changed under them). */
  clear(): void {
    this.queued = [];
  }

  get size(): number {
    return this.queued.length;
  }

  /** The queued cards, oldest first; empties the queue. */
  flush(): PrCardData[] {
    const cards = this.queued;
    this.queued = [];
    return cards;
  }
}

const PR_PAGE = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+$/;

/** Pure: only a plain GitHub PR page is ever handed to `gh`. */
export function isPrUrl(url: string): boolean {
  return PR_PAGE.test(url);
}

/** The PR's live title and state, from `gh pr view`. */
export async function readPrStatus(
  url: string,
  cwd: string,
  gh: GhRunner = runGh,
): Promise<PrStatus> {
  if (!isPrUrl(url)) throw new Error("not a GitHub pull request link");
  const raw = JSON.parse(
    await gh(["pr", "view", url, "--json", "title,state,headRefName,baseRefName"], cwd),
  ) as {
    title?: unknown;
    state?: unknown;
    headRefName?: unknown;
    baseRefName?: unknown;
  };
  const state = raw.state === "MERGED" || raw.state === "CLOSED" ? raw.state : "OPEN";
  return {
    title: typeof raw.title === "string" ? raw.title : "",
    state,
    ...(typeof raw.headRefName === "string" && raw.headRefName ? { head: raw.headRefName } : {}),
    ...(typeof raw.baseRefName === "string" && raw.baseRefName ? { base: raw.baseRefName } : {}),
  };
}
