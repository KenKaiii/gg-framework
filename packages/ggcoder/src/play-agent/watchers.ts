import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import type { PlayChannel } from "@kenkaiiii/gg-protocol";
import { projectWatchOf } from "@kenkaiiii/gg-engine/internal/core/play-channels.js";
import { playRoot, withPlayLock } from "@kenkaiiii/gg-engine/internal/core/play-store.js";
import { atomicWrite } from "@kenkaiiii/gg-engine/internal/core/session-storage.js";

/** Runs `gh` in `cwd`; rejects with its last lines (git-ship.ts's runGh). */
export type WatchGh = (args: readonly string[], cwd: string) => Promise<string>;

export interface PlayWatchersDeps {
  agentDir: string;
  gh: WatchGh;
  channels: () => Promise<PlayChannel[]>;
  /** playMail.notifyLead: a notice for a channel's captain, which decides what to do. */
  notify: (channelId: string, from: string, text: string) => void;
  now?: () => number;
  log?: (message: string, data?: Record<string, string>) => void;
  intervalMs?: number;
  firstDelayMs?: number;
}

export const WATCH_FILE = "watch.json";
export const WATCH_FROM = "GG watch";
export const WATCH_INTERVAL_MS = 5 * 60_000;
export const WATCH_FIRST_DELAY_MS = 60_000;
/** How long a folder gh can't read (no GitHub repo, logged out), or a missing gh, is left alone. */
export const WATCH_SKIP_MS = 60 * 60_000;
const RUNS_KEPT = 200;
const LOG_CHARS = 8000;
const COMMENT_CHARS = 600;
const COMMENTS_SHOWN = 5;

const projectStateSchema = z.object({
  runs: z.array(z.number()).optional(),
  prs: z.record(z.string(), z.string()).optional(),
});
type ProjectState = z.infer<typeof projectStateSchema>;
const watchFileSchema = z.object({
  schemaVersion: z.literal(1),
  projects: z.record(z.string(), projectStateSchema),
});

const runSchema = z.object({
  databaseId: z.number(),
  conclusion: z.string().nullable().optional(),
  status: z.string().optional(),
  workflowName: z.string().optional(),
  headBranch: z.string().optional(),
  displayTitle: z.string().optional(),
  url: z.string().optional(),
});
type Run = z.infer<typeof runSchema>;

const authorSchema = z.object({ login: z.string().optional() }).nullable().optional();
const prSchema = z.object({
  number: z.number(),
  title: z.string().optional(),
  url: z.string().optional(),
  reviewDecision: z.string().nullable().optional(),
  mergeable: z.string().optional(),
  comments: z
    .array(z.object({ author: authorSchema, body: z.string().optional() }).passthrough())
    .optional(),
  latestReviews: z
    .array(
      z
        .object({
          author: authorSchema,
          state: z.string().optional(),
          body: z.string().optional(),
          submittedAt: z.string().optional(),
        })
        .passthrough(),
    )
    .optional(),
});
type Pr = z.infer<typeof prSchema>;

function parseList<T>(raw: string, schema: z.ZodType<T>): T[] {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(value)) return [];
  return value.flatMap((v) => {
    const r = schema.safeParse(v);
    return r.success ? [r.data] : [];
  });
}

function clip(text: string, max: number): string {
  const t = text.trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

/** The last `max` characters: a failed log's cause is near its end. */
function tail(text: string, max: number): string {
  const t = text.trim();
  return t.length > max ? `…${t.slice(-max)}` : t;
}

/** A PR's activity, compared poll to poll: what changed decides whether it needs a job. */
interface PrPrint {
  decision: string;
  mergeable: string;
  comments: number;
  reviewed: string;
}

function printOf(pr: Pr, me: string): PrPrint {
  const others = <T extends { author?: { login?: string } | null }>(list: T[] | undefined): T[] =>
    (list ?? []).filter((x) => !me || x.author?.login !== me);
  const reviews = others(pr.latestReviews).filter((r) => r.state !== "APPROVED");
  return {
    decision: pr.reviewDecision ?? "",
    mergeable: pr.mergeable ?? "",
    comments: others(pr.comments).length,
    reviewed:
      reviews
        .map((r) => r.submittedAt ?? "")
        .sort()
        .at(-1) ?? "",
  };
}

function encodePrint(p: PrPrint): string {
  return JSON.stringify([p.decision, p.mergeable, p.comments, p.reviewed]);
}

function decodePrint(raw: string | undefined): PrPrint | null {
  if (!raw) return null;
  try {
    const [decision, mergeable, comments, reviewed] = JSON.parse(raw) as unknown[];
    return {
      decision: String(decision ?? ""),
      mergeable: String(mergeable ?? ""),
      comments: typeof comments === "number" ? comments : 0,
      reviewed: String(reviewed ?? ""),
    };
  } catch {
    return null;
  }
}

/** What's new on a PR since `before` that the captain should hear about; empty when nothing is. */
function prNews(pr: Pr, before: PrPrint, now: PrPrint, me: string): string[] {
  const news: string[] = [];
  if (now.decision === "CHANGES_REQUESTED" && before.decision !== "CHANGES_REQUESTED")
    news.push("A reviewer requested changes.");
  if (now.mergeable === "CONFLICTING" && before.mergeable !== "CONFLICTING")
    news.push("It has merge conflicts with its base branch.");
  const others = (pr.comments ?? []).filter((c) => !me || c.author?.login !== me);
  if (now.comments > before.comments) {
    const fresh = others.slice(before.comments).slice(-COMMENTS_SHOWN);
    news.push(
      `New comments:\n${fresh.map((c) => `- ${c.author?.login ?? "someone"}: ${clip(c.body ?? "", COMMENT_CHARS)}`).join("\n")}`,
    );
  }
  if (now.reviewed && now.reviewed > before.reviewed) {
    const fresh = (pr.latestReviews ?? []).filter(
      (r) =>
        (!me || r.author?.login !== me) &&
        r.state !== "APPROVED" &&
        (r.submittedAt ?? "") > before.reviewed,
    );
    news.push(
      `New reviews:\n${fresh.map((r) => `- ${r.author?.login ?? "someone"} (${r.state ?? "COMMENTED"}): ${clip(r.body ?? "", COMMENT_CHARS) || "(no summary; read its inline comments with gh)"}`).join("\n")}`,
    );
  }
  return news;
}

interface Watch {
  channelId: string;
  project: string;
  ci: boolean;
  pr: boolean;
}

/** What one check found: the state to keep, and a notice section when something is new. */
interface Found<T> {
  seen: T;
  notice?: string;
}

/** The last line of every notice: the captain decides, nothing starts on its own. */
export const WATCH_DECIDE =
  "Decide whether to start a job for this (start_job, with the ci or pr recipe), or just tell the user.";

/**
 * GG's CI and PR watchers: every few minutes, the projects of each channel
 * with watching on are checked with `gh`. A fresh failed CI run, or new review
 * activity or conflicts on one of the user's open PRs, becomes one notice per
 * project per poll for the channel's captain, which decides whether to start a
 * job. What was seen is kept in `watch.json`, so a restart doesn't repeat
 * notices; a project's first look only records.
 */
export function createPlayWatchers(deps: PlayWatchersDeps) {
  const now = deps.now ?? (() => Date.now());
  const log = deps.log ?? (() => {});
  const file = path.join(playRoot(deps.agentDir), WATCH_FILE);
  const skipped = new Map<string, number>();
  let ghUntil = 0;
  let me: string | null = null;
  let timer: NodeJS.Timeout | undefined;
  let stopped = true;
  let polling: Promise<void> | null = null;

  const readState = async (): Promise<Record<string, ProjectState>> => {
    try {
      const parsed = watchFileSchema.safeParse(JSON.parse(await fs.readFile(file, "utf-8")));
      return parsed.success ? parsed.data.projects : {};
    } catch {
      return {};
    }
  };

  const saveProject = (project: string, next: ProjectState): Promise<void> =>
    withPlayLock(file, async () => {
      const projects = { ...(await readState()), [project]: next };
      await fs.mkdir(path.dirname(file), { recursive: true });
      await atomicWrite(file, `${JSON.stringify({ schemaVersion: 1, projects }, null, 2)}\n`);
    });

  /** The user's GitHub login, once gh is there and signed in; null otherwise. */
  const login = async (): Promise<string | null> => {
    if (me !== null) return me;
    if (now() < ghUntil) return null;
    try {
      me = (await deps.gh(["api", "user", "--jq", ".login"], os.homedir())).trim();
      return me;
    } catch (error) {
      ghUntil = now() + WATCH_SKIP_MS;
      log("play watchers: gh is missing or signed out; CI and PR watching is off for now", {
        error: String(error),
      });
      return null;
    }
  };

  const watches = async (): Promise<Watch[]> => {
    const out: Watch[] = [];
    const taken = new Set<string>();
    for (const c of await deps.channels()) {
      for (const folder of c.folders) {
        const { ci, pr } = projectWatchOf(c, folder);
        if (!ci && !pr) continue;
        const project = path.resolve(folder);
        // A project in two watched channels is watched once, by the first.
        if (taken.has(project)) continue;
        taken.add(project);
        out.push({ channelId: c.id, project, ci, pr });
      }
    }
    return out;
  };

  const ghIn = async (w: Watch, args: readonly string[]): Promise<string | null> => {
    try {
      return await deps.gh(args, w.project);
    } catch (error) {
      skipped.set(w.project, now() + WATCH_SKIP_MS);
      log("play watchers: skipping a project gh can't read", {
        project: w.project,
        error: String(error),
      });
      return null;
    }
  };

  /** Runs not seen yet: a fresh failure (with no newer success on its workflow and branch) is news. */
  const checkCi = async (w: Watch, state: ProjectState): Promise<Found<number[]>> => {
    const raw = await ghIn(w, [
      "run",
      "list",
      "--limit",
      "10",
      "--json",
      "databaseId,conclusion,status,workflowName,headBranch,displayTitle,url",
    ]);
    if (raw === null) return { seen: state.runs ?? [] };
    const runs = parseList(raw, runSchema);
    const done = runs.filter((r) => r.status === "completed");
    const seen = new Set(state.runs ?? []);
    const first = state.runs === undefined;
    const fixedLater = (r: Run, i: number): boolean =>
      runs
        .slice(0, i)
        .some(
          (n) =>
            n.conclusion === "success" &&
            n.workflowName === r.workflowName &&
            n.headBranch === r.headBranch,
        );
    const failed = first
      ? undefined
      : runs.find(
          (r, i) =>
            r.status === "completed" &&
            r.conclusion === "failure" &&
            !seen.has(r.databaseId) &&
            !fixedLater(r, i),
        );
    const seenNow = [...new Set([...done.map((r) => r.databaseId), ...seen])].slice(0, RUNS_KEPT);
    if (!failed) return { seen: seenNow };
    // Too big or gone: the coder reads it with gh itself.
    const logText = await deps
      .gh(["run", "view", String(failed.databaseId), "--log-failed"], w.project)
      .then((log) => tail(log, LOG_CHARS))
      .catch(() => "");
    const notice = [
      `CI failed in ${path.basename(w.project)}: ${failed.workflowName ?? "a workflow"} on ${failed.headBranch ?? "a branch"}${failed.displayTitle ? ` ("${failed.displayTitle}")` : ""}.`,
      failed.url ? `Run: ${failed.url}` : "",
      logText
        ? `Failed steps' log (end):\n\`\`\`\n${logText}\n\`\`\``
        : `Read its log with: gh run view ${failed.databaseId} --log-failed`,
    ]
      .filter(Boolean)
      .join("\n\n");
    return { seen: seenNow, notice };
  };

  /** Each open PR's activity: new reviews, comments, requested changes or conflicts are news. */
  const checkPrs = async (
    w: Watch,
    state: ProjectState,
    user: string,
  ): Promise<Found<Record<string, string>>> => {
    const raw = await ghIn(w, [
      "pr",
      "list",
      "--state",
      "open",
      "--author",
      "@me",
      "--json",
      "number,title,url,reviewDecision,mergeable,comments,latestReviews",
    ]);
    if (raw === null) return { seen: state.prs ?? {} };
    const first = state.prs === undefined;
    const prints: Record<string, string> = {};
    const items: string[] = [];
    for (const p of parseList(raw, prSchema)) {
      const key = String(p.number);
      const before = decodePrint(state.prs?.[key]);
      // GitHub is still working out mergeability: look again next poll.
      if (p.mergeable === "UNKNOWN") {
        if (state.prs?.[key]) prints[key] = state.prs[key];
        continue;
      }
      const current = printOf(p, user);
      prints[key] = encodePrint(current);
      if (first) continue;
      const news = prNews(
        p,
        before ?? { decision: "", mergeable: "", comments: 0, reviewed: "" },
        current,
        user,
      );
      if (news.length > 0) {
        items.push(
          `PR #${p.number} "${p.title ?? ""}"${p.url ? ` (${p.url})` : ""}:\n${news.join("\n")}`,
        );
      }
    }
    if (items.length === 0) return { seen: prints };
    const notice = [
      `Activity on open pull requests in ${path.basename(w.project)}:`,
      ...items,
    ].join("\n\n");
    return { seen: prints, notice };
  };

  /** One project's check: at most one notice to its channel's captain per poll. */
  const pollProject = async (w: Watch, state: ProjectState, user: string): Promise<void> => {
    const next: ProjectState = { ...state };
    const notices: string[] = [];
    if (w.ci) {
      const found = await checkCi(w, state);
      next.runs = found.seen;
      if (found.notice) notices.push(found.notice);
    }
    if (w.pr && (skipped.get(w.project) ?? 0) <= now()) {
      const found = await checkPrs(w, state, user);
      next.prs = found.seen;
      if (found.notice) notices.push(found.notice);
    }
    if (JSON.stringify(next) !== JSON.stringify(state)) await saveProject(w.project, next);
    if (notices.length > 0) {
      deps.notify(w.channelId, WATCH_FROM, [...notices, WATCH_DECIDE].join("\n\n"));
    }
  };

  const pollOnce = async (): Promise<void> => {
    const list = (await watches()).filter((w) => (skipped.get(w.project) ?? 0) <= now());
    if (list.length === 0) return;
    const user = await login();
    if (user === null) return;
    const state = await readState();
    for (const w of list) {
      await pollProject(w, state[w.project] ?? {}, user).catch((error: unknown) =>
        log("play watchers: a project's check failed", {
          project: w.project,
          error: String(error),
        }),
      );
    }
  };

  const poll = (): Promise<void> => {
    polling ??= pollOnce()
      .catch((error: unknown) => log("play watchers: poll failed", { error: String(error) }))
      .finally(() => {
        polling = null;
      });
    return polling;
  };

  const schedule = (ms: number): void => {
    if (stopped) return;
    timer = setTimeout(() => {
      void poll().finally(() => schedule(deps.intervalMs ?? WATCH_INTERVAL_MS));
    }, ms);
    timer.unref?.();
  };

  return {
    start(): void {
      if (!stopped) return;
      stopped = false;
      schedule(deps.firstDelayMs ?? WATCH_FIRST_DELAY_MS);
    },
    stop(): void {
      stopped = true;
      if (timer) clearTimeout(timer);
      timer = undefined;
    },
    /** One check of every watched project; overlapping calls share one run. */
    pollOnce: poll,
  };
}

export type PlayWatchers = ReturnType<typeof createPlayWatchers>;
