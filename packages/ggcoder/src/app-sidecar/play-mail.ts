import path from "node:path";
import { randomUUID } from "node:crypto";
import type {
  PlayChannel,
  PlayJobRecord,
  PlayMessageMarker,
  PlayReplyMarker,
} from "@kenkaiiii/gg-protocol";
import type { RunOutcome } from "@kenkaiiii/gg-engine/internal/core/session-manager.js";
import { folderInside } from "@kenkaiiii/gg-engine/internal/core/play-store.js";
import type { LeadJobInput } from "../play-agent/lead-agent.js";
import { withRecipe } from "../play-agent/recipes.js";

/** The display hint a delivered prompt carries on its user bubble. */
export type PlayHint = { playMessage: PlayMessageMarker } | { playReply: PlayReplyMarker };

/** What mail needs from a live session. */
export interface PlayMailTarget {
  id: string;
  sessionPath: () => string | undefined;
  isBusy: () => boolean;
  /** Run one prompt carrying `hint`; resolves when the run ends. */
  prompt: (text: string, hint: PlayHint) => Promise<void>;
  /** The final assistant text of the latest run. */
  lastAnswer: () => string;
  wasStopped?: () => boolean;
  release?: () => void;
}

/** A run a coder took after its job had ended. */
export interface PlayFollowUp {
  /** A late answer changes how the job went; a background alert only adds to it. */
  cause: "answer" | "alert";
  channelId: string;
  project: string;
  sessionPath: string | undefined;
  outcome: RunOutcome | null;
  answer: string;
}

export interface PlayCoderControl {
  playChannelId?: string | null;
  playProject?: string | null;
  stopPlayCoder?: () => Promise<"cancelled" | "idle" | "failed">;
}

export interface PlayMailDeps {
  sessions: () => Iterable<PlayCoderControl>;
  channels: () => Promise<PlayChannel[]>;
  /** A fresh coder session for one job in a channel's project. */
  openCoder: (channel: PlayChannel, project: string) => Promise<PlayMailTarget>;
  /** Note a job's session on the channel, so it's known as a coder session later. */
  recordJob: (channelId: string, record: PlayJobRecord) => Promise<void>;
  /** Note when a recorded job ended and its one-line outcome, for the captain's work log. */
  finishJob: (
    channelId: string,
    sessionPath: string,
    outcome: string,
    endedAt: string,
  ) => Promise<void>;
  /** A channel's captain session, opened headless when no window has it. */
  lead: (channelId: string) => Promise<PlayMailTarget>;
  /** Something about the channels' work changed: broadcast `play_state`. */
  onChange: () => void;
  newId?: () => string;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
  log?: (message: string, data?: Record<string, string>) => void;
}

interface RunningJob {
  channelId: string;
  title: string;
  session?: PlayMailTarget;
  sessionPath: string | null;
  stopped: boolean;
  finishing: boolean;
}

interface Job {
  channelId: string;
  /** The project as listed on the channel. */
  project: string;
  title: string;
  text: string;
  from: string;
  messageId: string;
}

/** A coder's live state in a channel, as mail knows it. */
export interface PlayCoderMail {
  /** True while one of this channel's jobs runs in the project. */
  running: boolean;
  /** The running job's session, once it's open. */
  sessionId: string | null;
  sessionPath: string | null;
  /** The running job's title, else the first waiting job's. */
  title: string | null;
  /** This channel's jobs waiting in the project. */
  queued: number;
}

const IDLE_POLL_MS = 500;
const BUSY_RETRIES = 20;
const TITLE_MAX = 80;
const OUTCOME_MAX = 160;
/** Jobs that can wait behind the running one in a project. */
export const QUEUE_MAX = 1;

/** Projects whose description's first line has every word of `named` (3+ letters). */
function describedAs(channel: PlayChannel, named: string): string[] {
  const words = named.split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
  if (words.length === 0) return [];
  return channel.folders.filter((f) => {
    const first = (channel.about[f] ?? "").split("\n")[0]?.toLowerCase() ?? "";
    return words.every((w) => first.includes(w));
  });
}

export function jobTitle(text: string): string {
  const line = text.trim().split("\n")[0]?.trim() ?? "";
  return line.length > TITLE_MAX ? `${line.slice(0, TITLE_MAX - 1)}…` : line || "Job";
}

/** A job's outcome for the work log: the first line of the coder's answer, bold marks dropped. */
export function jobOutcome(answer: string): string {
  const line =
    answer
      .split("\n")
      .map((l) => l.replace(/\*\*/g, "").trim())
      .find((l) => l.length > 0) ?? "";
  return line.length > OUTCOME_MAX ? `${line.slice(0, OUTCOME_MAX - 1)}…` : line || "(no answer)";
}

/**
 * The project a job runs in, as listed on the channel. Named by absolute path
 * (a project, or a folder inside one), by folder name, or by words from the
 * first line of its description.
 */
export function projectFor(channel: PlayChannel, named: string): string | { error: string } {
  const list = channel.folders.length > 0 ? channel.folders.join(", ") : "none yet";
  const add = "Add it with add_folders first.";
  if (channel.folders.length === 0) {
    return { error: `#${channel.name} has no projects yet. Add one with add_folders first.` };
  }
  const name = named.trim();
  if (path.isAbsolute(name)) {
    const dir = path.resolve(name);
    const hit =
      channel.folders.find((f) => path.resolve(f) === dir) ??
      channel.folders.find((f) => folderInside(f, dir));
    return hit ?? { error: `${dir} isn't one of #${channel.name}'s projects (${list}). ${add}` };
  }
  const lower = name.toLowerCase();
  const byName = channel.folders.filter((f) => path.basename(f).toLowerCase() === lower);
  const hits = byName.length > 0 ? byName : describedAs(channel, lower);
  if (hits.length === 1 && hits[0]) return hits[0];
  if (hits.length > 1)
    return { error: `"${name}" could mean ${hits.join(" or ")}; pass the full path.` };
  return { error: `No project called "${name}" in #${channel.name} (${list}). ${add}` };
}

/**
 * Play's mail: the captain's start_job delivered. Every job opens a fresh
 * coder session; one job runs per project at a time (two writers in one
 * checkout would trip over each other), and at most one more waits. Unless
 * stopped, the coder's final answer goes back to the channel's
 * captain, once the captain is idle; watcher notices reach it the same way.
 */
export function createPlayMail(deps: PlayMailDeps) {
  const newId = deps.newId ?? (() => randomUUID());
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const log = deps.log ?? (() => {});
  const now = deps.now ?? (() => new Date());
  const running = new Map<string, RunningJob>();
  const queues = new Map<string, Job[]>();
  // One chain per captain: what it hears arrives in order, one turn at a time.
  const leadChains = new Map<string, Promise<void>>();

  const projectKey = (project: string): string => path.resolve(project);

  /** Prompt once the session is idle; someone typing in between only delays it. */
  const promptWhenIdle = async (
    target: PlayMailTarget,
    text: string,
    hint: PlayHint,
    job?: RunningJob,
  ): Promise<void> => {
    for (let attempt = 0; ; attempt++) {
      while (!job?.stopped && target.isBusy()) await sleep(IDLE_POLL_MS);
      if (job?.stopped) return;
      try {
        await target.prompt(text, hint);
        return;
      } catch (error) {
        const busy = error instanceof Error && /busy/i.test(error.message);
        if (!busy || attempt >= BUSY_RETRIES) throw error;
        await sleep(IDLE_POLL_MS);
      }
    }
  };

  const toLead = (channelId: string, text: string, hint: PlayHint): Promise<void> => {
    const run = async (): Promise<void> => {
      const lead = await deps.lead(channelId);
      await promptWhenIdle(lead, text, hint);
    };
    const next = (leadChains.get(channelId) ?? Promise.resolve())
      .then(run)
      .catch((error: unknown) => {
        log("message to the captain failed", { channelId, error: String(error) });
      });
    leadChains.set(channelId, next);
    return next;
  };

  /** A coder's answer, to its channel's captain. */
  const replyToLead = (
    from: { channelId: string; project: string; messageId: string; sessionPath?: string },
    answer: string,
  ): Promise<void> => {
    const folder = path.basename(from.project);
    return toLead(from.channelId, `Reply from ${folder}:\n\n${answer}`, {
      playReply: {
        from: folder,
        messageId: from.messageId,
        project: from.project,
        ...(from.sessionPath ? { sessionPath: from.sessionPath } : {}),
      },
    });
  };

  /** Note in the captain's work log how a job went. */
  const recordOutcome = (channelId: string, sessionPath: string, outcome: string): Promise<void> =>
    deps
      .finishJob(channelId, sessionPath, outcome, now().toISOString())
      .catch((error: unknown) =>
        log("recording a job's outcome failed", { channelId, error: String(error) }),
      );

  const start = async (job: Job): Promise<void> => {
    const key = projectKey(job.project);
    const { title } = job;
    const entry: RunningJob = {
      channelId: job.channelId,
      title,
      sessionPath: null,
      stopped: false,
      finishing: false,
    };
    running.set(key, entry);
    deps.onChange();
    let sessionPath: string | undefined;
    const reply = (answer: string): Promise<void> =>
      replyToLead({ ...job, sessionPath }, answer.trim() || "(no answer)");
    const finish = async (outcome: string): Promise<void> => {
      entry.finishing = true;
      if (sessionPath) await recordOutcome(job.channelId, sessionPath, outcome);
    };
    try {
      const channel = (await deps.channels()).find((c) => c.id === job.channelId);
      if (entry.stopped) return;
      if (!channel) throw new Error("The channel is gone.");
      const session = await deps.openCoder(channel, job.project);
      entry.session = session;
      if (entry.stopped) return;
      sessionPath = session.sessionPath();
      if (sessionPath) {
        await deps.recordJob(job.channelId, {
          project: job.project,
          sessionPath,
          title,
          startedAt: now().toISOString(),
        });
      }
      entry.sessionPath = sessionPath ?? null;
      deps.onChange();
      await promptWhenIdle(
        session,
        job.text,
        {
          playMessage: { from: job.from, messageId: job.messageId, title },
        },
        entry,
      );
      // A stopped coder has no final answer. Sending partial text could restart the job.
      if (entry.stopped || session.wasStopped?.()) {
        await finish(entry.stopped ? "Stopped by the captain." : "Stopped.");
        return;
      }
      const answer = session.lastAnswer();
      await finish(jobOutcome(answer));
      void reply(answer);
    } catch (error) {
      if (entry.stopped) {
        await finish("Stopped by the captain.");
        return;
      }
      log("play job failed", {
        channelId: job.channelId,
        project: job.project,
        error: String(error),
      });
      const message = error instanceof Error ? error.message : String(error);
      await finish(jobOutcome(`Couldn't run: ${message}`));
      void reply(`The job couldn't run: ${message}`);
    } finally {
      entry.session?.release?.();
      running.delete(key);
      const queue = queues.get(key);
      const next = queue?.shift();
      if (queue && queue.length === 0) queues.delete(key);
      deps.onChange();
      if (next) void start(next);
    }
  };

  return {
    /** Start a job for a project's coder in a channel; returns what happened. */
    async startJob(channelId: string, input: LeadJobInput, from: string): Promise<string> {
      const channel = (await deps.channels()).find((c) => c.id === channelId);
      if (!channel) return "This channel is gone.";
      const project = projectFor(channel, input.project);
      if (typeof project !== "string") return `Not started: ${project.error}`;
      const job: Job = {
        channelId,
        project,
        title: jobTitle(input.title?.trim() || input.text),
        text: withRecipe(input.text, input.recipe),
        from,
        messageId: newId(),
      };
      const key = projectKey(project);
      const folder = path.basename(project);
      if (running.has(key)) {
        const queue = queues.get(key) ?? [];
        if (queue.length >= QUEUE_MAX) {
          return `Not started: ${folder} already has a job running and one waiting. Wait for its reply first.`;
        }
        queues.set(key, [...queue, job]);
        deps.onChange();
        return `Queued in ${folder}: it starts when the current job there ends. Its coder's answer will come back to you.`;
      }
      void start(job);
      return `Job started in ${folder}. Its coder's answer will come back to you.`;
    },
    async stopJob(channelId: string, named: string): Promise<string> {
      const channel = (await deps.channels()).find((c) => c.id === channelId);
      if (!channel) return "This channel is gone.";
      const project = projectFor(channel, named);
      if (typeof project !== "string") return `Not stopped: ${project.error}`;
      const key = projectKey(project);
      const folder = path.basename(project);
      // Remove only our follow-up before aborting: settlement starts the next job immediately.
      const queue = queues.get(key) ?? [];
      const kept = queue.filter((j) => j.channelId !== channelId);
      const removed = kept.length !== queue.length;
      if (removed) {
        if (kept.length) queues.set(key, kept);
        else queues.delete(key);
        deps.onChange();
      }
      const entry = running.get(key);
      const active = entry?.channelId === channelId && !entry.finishing;
      if (active) entry.stopped = true;
      // A late approval or a user message can keep a coder working after its job ended.
      const stops: Promise<"cancelled" | "idle" | "failed">[] = [];
      for (const s of deps.sessions()) {
        if (
          s.playChannelId === channelId &&
          s.playProject &&
          projectKey(s.playProject) === key &&
          s.stopPlayCoder
        ) {
          stops.push(s.stopPlayCoder());
        }
      }
      const results = await Promise.all(stops);
      const waiting = removed ? `Cancelled the waiting job in ${folder}.` : "";
      if (results.includes("failed")) {
        return `Stop requested in ${folder}, but the coder hasn't confirmed it stopped. ${waiting}`.trim();
      }
      if (active || results.includes("cancelled")) {
        return `Stopped the coder in ${folder}. ${waiting}`.trim();
      }
      return waiting || `No job running or waiting in ${folder} for this channel.`;
    },
    /** Tell the captain how a coder's follow-up run went: it only has the job's own reply. */
    async followUp(run: PlayFollowUp): Promise<void> {
      const { channelId, sessionPath } = run;
      const replaces = run.cause === "answer";
      const stopped = run.outcome === "aborted";
      const failed = run.outcome === "failed";
      const answer = failed
        ? "The coder carried on after that reply and hit an error before it finished. Check what actually happened before you tell the user."
        : run.answer.trim() || "(no answer)";
      if (sessionPath && replaces) {
        await recordOutcome(channelId, sessionPath, stopped ? "Stopped." : jobOutcome(answer));
      }
      // Like a stopped job, a stopped follow-up has no final answer to send.
      if (stopped) return;
      await replyToLead(
        { ...run, messageId: newId() },
        `Update${replaces ? ", replacing this coder's last reply" : " after its job ended"}:\n\n${answer}`,
      );
    },
    /** A notice for a channel's captain (a watcher's event): one turn, once it's idle. */
    notifyLead(channelId: string, from: string, text: string): Promise<void> {
      return toLead(channelId, text, { playMessage: { from, messageId: newId() } });
    },
    /** A project's coder in a channel, as mail knows it. */
    coder(channelId: string, project: string): PlayCoderMail {
      const key = projectKey(project);
      const entry = running.get(key);
      const mine = entry?.channelId === channelId ? entry : undefined;
      const waiting = (queues.get(key) ?? []).filter((j) => j.channelId === channelId);
      const next = waiting[0];
      return {
        running: mine !== undefined,
        sessionId: mine?.session?.id ?? null,
        sessionPath: mine?.sessionPath ?? null,
        title: mine?.title ?? next?.title ?? null,
        queued: waiting.length,
      };
    },
    /** Settles once every message so far has reached its captain (tests). */
    flushReplies: async (): Promise<void> => {
      await Promise.all(leadChains.values());
    },
  };
}

export type PlayMail = ReturnType<typeof createPlayMail>;
