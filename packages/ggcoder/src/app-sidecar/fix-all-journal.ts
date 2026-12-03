import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type {
  FixAllDone,
  FixAllFinding,
  FixAllGroup,
  FixAllSetAside,
  FixAllStep,
} from "@kenkaiiii/gg-protocol";
import { retryWindowsReplace } from "@kenkaiiii/gg-engine/internal/core/session-storage.js";
import type { FixCheck } from "./fix-all-checks.js";

// A Fix all run's record, written after every transition so a quit or crash mid-run can be
// resumed: `~/.gg/feature-maps/<hash>.fix-all.json`, next to the map's own state.

export type FixAllJournalStatus = "running" | "paused" | "gate" | "done" | "stopped";

export interface FixAllJournal {
  readonly version: 1;
  readonly status: FixAllJournalStatus;
  readonly step: FixAllStep | null;
  readonly reason: string | null;
  /** The checkout root the run works in. */
  readonly root: string;
  readonly branch: string;
  /** The commit the branch started from. */
  readonly base: string;
  /** The last commit a rollback goes back to. */
  readonly checkpoint: string;
  /** Commits this run made. */
  readonly commits: readonly string[];
  readonly startCount: number;
  readonly steps: number;
  readonly failStreak: number;
  readonly restructureConfirmed: boolean;
  /** Action ids set aside: never queued again. */
  readonly settled: readonly string[];
  /** Action id → times a passing fix left it still flagged. */
  readonly retried: Readonly<Record<string, number>>;
  /** The group in progress; non-null while a step is unfinished. */
  readonly current: FixAllGroup | null;
  readonly done: readonly FixAllDone[];
  readonly setAside: readonly FixAllSetAside[];
  readonly needsYou: readonly FixAllFinding[];
  readonly next: readonly FixAllGroup[];
  /** Groups still queued after the current one (`next` is capped). */
  readonly queued: number;
  /** Files the last rollback discarded, or a resume would. */
  readonly discard: readonly string[];
  /** How many fixes were done when the full checks last passed (fixes are checked scoped). */
  readonly fullAt?: number;
  /** The checks that passed at the start: every fix runs (some of) these, resumed or not. */
  readonly checks?: readonly FixCheck[];
  /** Checks left out and code left for the user, in a sentence. */
  readonly unchecked?: string | null;
  readonly startedAt: string;
  readonly updatedAt: string;
}

/** Journals of runs in progress in this process. One left `running` without it was cut short. */
const live = new Set<string>();

export const markJournalLive = (file: string, on: boolean): void => {
  if (on) live.add(file);
  else live.delete(file);
};

export function fixAllJournalPath(stateDir: string, root: string): string {
  const hash = createHash("sha256").update(root).digest("hex").slice(0, 16);
  return path.join(stateDir, `${hash}.fix-all.json`);
}

const STATUSES: ReadonlySet<string> = new Set(["running", "paused", "gate", "done", "stopped"]);

function valid(o: unknown): o is FixAllJournal {
  if (typeof o !== "object" || o === null) return false;
  const j = o as Record<string, unknown>;
  const str = (k: string): boolean => typeof j[k] === "string" && (j[k] as string).length > 0;
  const arr = (k: string): boolean => Array.isArray(j[k]);
  return (
    j.version === 1 &&
    typeof j.status === "string" &&
    STATUSES.has(j.status) &&
    ["root", "branch", "base", "checkpoint", "startedAt", "updatedAt"].every(str) &&
    ["commits", "settled", "done", "setAside", "needsYou", "next", "discard"].every(arr) &&
    typeof j.retried === "object" &&
    j.retried !== null &&
    ["startCount", "steps", "failStreak", "queued"].every((k) => typeof j[k] === "number") &&
    (j.checks === undefined ||
      (Array.isArray(j.checks) &&
        j.checks.every(
          (c: unknown) =>
            typeof c === "object" &&
            c !== null &&
            typeof (c as Record<string, unknown>).command === "string" &&
            typeof (c as Record<string, unknown>).language === "string",
        )))
  );
}

export interface LoadedJournal {
  readonly journal: FixAllJournal;
  /** It says running, but nothing in this process is running it: the app quit mid-run. */
  readonly interrupted: boolean;
}

/** The run's journal, or null when there's none (or it can't be read). */
export async function loadFixAllJournal(file: string): Promise<LoadedJournal | null> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(await fs.readFile(file, "utf8"));
  } catch {
    return null;
  }
  if (!valid(parsed)) return null;
  return { journal: parsed, interrupted: parsed.status === "running" && !live.has(file) };
}

/** Write it whole or not at all: a temp file renamed over the old one. */
export async function saveFixAllJournal(file: string, journal: FixAllJournal): Promise<void> {
  const tmp = `${file}.${randomUUID()}.tmp`;
  try {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(tmp, JSON.stringify(journal));
    await retryWindowsReplace(() => fs.rename(tmp, file));
  } catch (error) {
    await fs.rm(tmp, { force: true }).catch(() => {});
    throw error;
  }
}

export async function removeFixAllJournal(file: string): Promise<void> {
  await fs.rm(file, { force: true });
}

/** Checkout roots of every Fix all run still going or waiting on the user (running, paused, gate). */
export async function activeFixAllRoots(stateDir: string): Promise<string[]> {
  let names: string[];
  try {
    names = await fs.readdir(stateDir);
  } catch {
    return [];
  }
  const roots: string[] = [];
  for (const name of names) {
    if (!name.endsWith(".fix-all.json")) continue;
    const got = await loadFixAllJournal(path.join(stateDir, name));
    const status = got?.journal.status;
    if (got && (status === "running" || status === "paused" || status === "gate")) {
      roots.push(got.journal.root);
    }
  }
  return roots;
}
