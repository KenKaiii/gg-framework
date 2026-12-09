import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import type {
  PlayChannel,
  PlayChannelCreateInput,
  PlayChannelUpdateInput,
  PlayCritter,
  PlayJobRecord,
  PlayLead,
  PlayRiskyKind,
  PlayWatch,
} from "@kenkaiiii/gg-protocol";
import {
  critterSchema,
  pickCritter,
  playHash,
  playRoot,
  playSlug,
  withFolderAdded,
  withPlayLock,
  type PlayResult,
} from "./play-store.js";
import { atomicWrite } from "./session-storage.js";

/**
 * Play's channels, in `~/.gg/play/channels.json`. Each channel has one captain
 * (a session whose cwd is `~/.gg/play/channels/<id>`), up to 20 described
 * projects, and a record of every job: each runs in a fresh coder session,
 * listed here so a coder session is known as one when it's reopened.
 */

export const PLAY_CHANNELS_FILE = "channels.json";
export const PLAY_CHANNEL_NAME_MAX = 10;
/** One word: letters and digits, joined by single dashes. */
export const PLAY_CHANNEL_NAME_RULE = /^[A-Za-z0-9]+(-[A-Za-z0-9]+)*$/;
export const PLAY_CHANNELS_MAX = 24;
/** Projects one channel can have. */
export const PLAY_CHANNEL_FOLDERS_MAX = 20;
/** Characters in one project's description. */
export const PLAY_ABOUT_MAX = 600;
/** Job records one channel keeps, newest first. */
export const PLAY_JOBS_MAX = 200;
// Names written before the one-word rule stay readable.
const STORED_NAME_MAX = 40;

/** "Captain" in 21 languages: each channel's captain takes one nobody else has. */
export const LEAD_NAMES: readonly string[] = [
  "Capitano",
  "Taichō",
  "Kapitän",
  "Kaptein",
  "Capitaine",
  "Capitán",
  "Capitão",
  "Kapitan",
  "Kapteeni",
  "Kaptan",
  "Kapitány",
  "Kapitein",
  "Kaptajn",
  "Kapten",
  "Kapitonas",
  "Kapetan",
  "Căpitan",
  "Kapteinn",
  "Seonjang",
  "Nahodha",
  "Kapena",
];

/** Every kind of risky step, in the order the app lists them. */
export const PLAY_RISKY_KINDS: readonly PlayRiskyKind[] = [
  "push",
  "merge",
  "branch-delete",
  "install",
  "deps",
  "env",
];
const riskyKindSchema = z.enum(PLAY_RISKY_KINDS as [PlayRiskyKind, ...PlayRiskyKind[]]);
// Kinds this build doesn't know are dropped, not fatal: the file stays readable.
const allowStepsSchema = z
  .array(z.string())
  .transform((kinds) => PLAY_RISKY_KINDS.filter((k) => kinds.includes(k)));
const allowPatchSchema = z.partialRecord(riskyKindSchema, z.boolean());

const watchSchema = z.object({ ci: z.boolean(), pr: z.boolean() });
const watchPatchSchema = z.object({ ci: z.boolean().optional(), pr: z.boolean().optional() });
const aboutSchema = z.record(z.string().min(1), z.string().max(PLAY_ABOUT_MAX));
const leadSchema = z.object({ name: z.string().min(1).max(40), critter: critterSchema });
const jobSchema = z.object({
  project: z.string().min(1),
  sessionPath: z.string().min(1),
  title: z.string(),
  startedAt: z.string(),
  endedAt: z.string().optional(),
  outcome: z.string().optional(),
});

// Older files carry memberIds, threads and a section: zod drops them. A missing
// captain is filled in by readChannels and saved by ensureChannelLeads.
const channelSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(STORED_NAME_MAX),
  lead: leadSchema.optional(),
  folders: z.array(z.string().min(1)).max(PLAY_CHANNEL_FOLDERS_MAX).optional(),
  about: aboutSchema.optional(),
  // Before fresh coders: one ongoing session per project, read as job records.
  coders: z.record(z.string().min(1), z.string().min(1)).optional(),
  jobs: z.array(jobSchema).optional(),
  watch: watchSchema.optional(),
  projectWatch: z.record(z.string().min(1), watchSchema).optional(),
  allowSteps: allowStepsSchema.optional(),
  leadSessionPath: z.string().min(1).optional(),
  createdAt: z.string(),
});
type StoredChannel = z.infer<typeof channelSchema>;

const channelsFileSchema = z.object({
  schemaVersion: z.literal(1),
  channels: z.array(channelSchema).max(PLAY_CHANNELS_MAX),
});

/** Only the entries of projects still on the list. */
function keptFor<T>(folders: readonly string[], record: Record<string, T>): Record<string, T> {
  const kept: Record<string, T> = {};
  for (const f of folders) {
    const value = record[f];
    if (value !== undefined) kept[f] = value;
  }
  return kept;
}

/** Only the jobs of projects still on the list. */
function jobsFor(folders: readonly string[], jobs: readonly PlayJobRecord[]): PlayJobRecord[] {
  const kept = new Set(folders);
  return jobs.filter((j) => kept.has(j.project));
}

/** A stored channel's jobs, with an older per-project coder map read as job records. */
function storedJobs(c: StoredChannel): PlayJobRecord[] {
  const jobs = [...(c.jobs ?? [])];
  const known = new Set(jobs.map((j) => j.sessionPath));
  for (const [project, sessionPath] of Object.entries(c.coders ?? {})) {
    if (known.has(sessionPath)) continue;
    jobs.push({ project, sessionPath, title: "Earlier work", startedAt: c.createdAt });
  }
  return jobs.slice(0, PLAY_JOBS_MAX);
}

const channelNameSchema = z
  .string()
  .trim()
  .min(1, "Give the channel a name")
  .max(PLAY_CHANNEL_NAME_MAX, `Keep the name to ${PLAY_CHANNEL_NAME_MAX} characters`)
  .regex(PLAY_CHANNEL_NAME_RULE, "Use one word: letters, digits and dashes");

const createInputSchema = z.object({ name: channelNameSchema });

const updateInputSchema = z.object({
  name: channelNameSchema.optional(),
  watch: watchPatchSchema.optional(),
  projectWatch: z.object({ folder: z.string().min(1), watch: watchPatchSchema }).optional(),
  allowSteps: allowPatchSchema.optional(),
});

/** Folder holding every channel's folder. */
export function playChannelsDir(agentDir: string): string {
  return path.join(playRoot(agentDir), "channels");
}

/** A channel's folder: its captain session's cwd. */
export function playChannelDir(agentDir: string, id: string): string {
  return path.join(playChannelsDir(agentDir), id);
}

/** The channel id a folder belongs to, or null when it isn't a channel's folder. */
export function channelIdOfDir(agentDir: string, dir: string): string | null {
  const resolved = path.resolve(dir);
  const parent = path.resolve(playChannelsDir(agentDir));
  if (path.dirname(resolved) !== parent) return null;
  const id = path.basename(resolved);
  return id && id !== "." && id !== ".." ? id : null;
}

/**
 * A captain for a new channel: a name no other channel's captain has, at
 * random; once all are taken, one of the least used. Its face is unused too.
 */
export function pickLead(
  channels: readonly Pick<PlayChannel, "lead">[],
  random: () => number = Math.random,
): PlayLead {
  const uses = new Map<string, number>(LEAD_NAMES.map((n) => [n, 0]));
  for (const c of channels) uses.set(c.lead.name, (uses.get(c.lead.name) ?? 0) + 1);
  const fewest = Math.min(...LEAD_NAMES.map((n) => uses.get(n) ?? 0));
  const pool = LEAD_NAMES.filter((n) => (uses.get(n) ?? 0) === fewest);
  const name = pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))] ?? "Capitano";
  const used: PlayCritter[] = channels.map((c) => c.lead.critter);
  return { name, critter: pickCritter(name, used) };
}

/** A repeatable random in [0, 1) from a seed, for captains filled in on read. */
function seeded(seed: string): () => number {
  let n = 0;
  return () => playHash(`${seed}:${n++}`) / 2 ** 32;
}

/** Stored channels as PlayChannels: defaults filled, a missing captain picked from the id. */
function complete(stored: readonly StoredChannel[]): PlayChannel[] {
  const out: PlayChannel[] = [];
  for (const [i, s] of stored.entries()) {
    const {
      lead,
      folders = [],
      about = {},
      coders: _coders,
      jobs: _jobs,
      watch,
      projectWatch = {},
      allowSteps = [],
      ...c
    } = s;
    const later = stored.slice(i + 1).flatMap((s) => (s.lead ? [{ lead: s.lead }] : []));
    const others = [...out, ...later];
    out.push({
      ...c,
      lead: lead ?? pickLead(others, seeded(c.id)),
      folders,
      about: keptFor(folders, about),
      jobs: jobsFor(folders, storedJobs(s)),
      watch: watch ?? { ci: true, pr: true },
      projectWatch: keptFor(folders, projectWatch),
      allowSteps,
    });
  }
  return out;
}

async function readStored(root: string): Promise<StoredChannel[]> {
  let raw: string;
  try {
    raw = await fs.readFile(path.join(root, PLAY_CHANNELS_FILE), "utf-8");
  } catch {
    return [];
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  const result = channelsFileSchema.safeParse(parsed);
  return result.success ? result.data.channels : [];
}

/** Every channel in `root`'s channels file; empty when it's absent or invalid. */
export async function readChannels(root: string): Promise<PlayChannel[]> {
  return complete(await readStored(root));
}

async function writeChannels(root: string, channels: PlayChannel[]): Promise<void> {
  await fs.mkdir(root, { recursive: true });
  await atomicWrite(
    path.join(root, PLAY_CHANNELS_FILE),
    `${JSON.stringify({ schemaVersion: 1, channels }, null, 2)}\n`,
  );
}

function withChannelsLock<T>(root: string, change: () => Promise<T>): Promise<T> {
  return withPlayLock(path.join(root, PLAY_CHANNELS_FILE), change);
}

/** Change one channel under the lock; `edit` returns the new channel or an error. */
function changeChannel(
  root: string,
  id: string,
  edit: (
    current: PlayChannel,
    channels: PlayChannel[],
  ) => PlayResult<PlayChannel> | Promise<PlayResult<PlayChannel>>,
): Promise<PlayResult<PlayChannel>> {
  return withChannelsLock(root, async (): Promise<PlayResult<PlayChannel>> => {
    const channels = await readChannels(root);
    const current = channels.find((c) => c.id === id);
    if (!current) return { ok: false, error: "Unknown channel" };
    const next = await edit(current, channels);
    if (!next.ok) return next;
    await writeChannels(
      root,
      channels.map((c) => (c.id === id ? next.value : c)),
    );
    return next;
  });
}

/** Save a captain for every channel that has none yet (channels written before captains). */
export async function ensureChannelLeads(root: string): Promise<void> {
  await withChannelsLock(root, async () => {
    const stored = await readStored(root);
    if (stored.every((c) => c.lead)) return;
    await writeChannels(root, complete(stored));
  });
}

function firstIssue(error: z.ZodError, fallback: string): string {
  return error.issues[0]?.message ?? fallback;
}

/** Start a channel: a name, its own captain, no projects yet, both watchers on, every risky step asking. */
export async function createChannel(
  root: string,
  input: PlayChannelCreateInput,
  now = new Date(),
  random: () => number = Math.random,
): Promise<PlayResult<PlayChannel>> {
  const parsed = createInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error, "Invalid channel") };
  const { name } = parsed.data;
  return withChannelsLock(root, async (): Promise<PlayResult<PlayChannel>> => {
    const channels = await readChannels(root);
    if (channels.length >= PLAY_CHANNELS_MAX) {
      return { ok: false, error: `There are already ${PLAY_CHANNELS_MAX} channels` };
    }
    if (channels.some((c) => c.name.toLowerCase() === name.toLowerCase())) {
      return { ok: false, error: `There's already a channel called ${name}` };
    }
    const base = playSlug(name);
    let id = base;
    for (let n = 2; channels.some((c) => c.id === id); n++) id = `${base}-${n}`;
    const channel: PlayChannel = {
      id,
      name,
      lead: pickLead(channels, random),
      folders: [],
      about: {},
      jobs: [],
      watch: { ci: true, pr: true },
      projectWatch: {},
      allowSteps: [],
      createdAt: now.toISOString(),
    };
    await writeChannels(root, [...channels, channel]);
    return { ok: true, value: channel };
  });
}

/** A project's watchers: its own entry, else the channel default. */
export function projectWatchOf(
  channel: Pick<PlayChannel, "folders" | "watch" | "projectWatch">,
  folder: string,
): PlayWatch {
  const own = channel.projectWatch[folder];
  if (own) return own;
  const want = path.resolve(folder);
  const key = channel.folders.find((f) => path.resolve(f) === want);
  return (key && channel.projectWatch[key]) || channel.watch;
}

/** Each watcher across a channel's projects: on for all, off for all, or mixed. */
export function allWatch(channel: Pick<PlayChannel, "folders" | "watch" | "projectWatch">): {
  ci: boolean | "mixed";
  pr: boolean | "mixed";
} {
  const across = (key: keyof PlayWatch): boolean | "mixed" => {
    if (channel.folders.length === 0) return channel.watch[key];
    const on = channel.folders.filter((f) => projectWatchOf(channel, f)[key]).length;
    return on === channel.folders.length ? true : on === 0 ? false : "mixed";
  };
  return { ci: across("ci"), pr: across("pr") };
}

/**
 * Rename a channel, turn watchers on or off, or allow risky steps: `watch` sets the
 * default and that watcher for every project, `projectWatch` sets one project's,
 * `allowSteps` allows a kind of risky step for good (true) or asks again (false).
 */
export async function updateChannel(
  root: string,
  id: string,
  input: PlayChannelUpdateInput,
): Promise<PlayResult<PlayChannel>> {
  const parsed = updateInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error, "Invalid change") };
  const { name, watch, projectWatch, allowSteps } = parsed.data;
  return changeChannel(root, id, (current, channels) => {
    if (name && channels.some((c) => c.id !== id && c.name.toLowerCase() === name.toLowerCase())) {
      return { ok: false, error: `There's already a channel called ${name}` };
    }
    let next: PlayChannel = { ...current, ...(name ? { name } : {}) };
    if (watch) {
      const own: Record<string, PlayWatch> = {};
      for (const [f, w] of Object.entries(current.projectWatch)) own[f] = { ...w, ...watch };
      next = { ...next, watch: { ...current.watch, ...watch }, projectWatch: own };
    }
    if (allowSteps) {
      const on = (k: PlayRiskyKind) => allowSteps[k] ?? next.allowSteps.includes(k);
      next = { ...next, allowSteps: PLAY_RISKY_KINDS.filter(on) };
    }
    if (projectWatch) {
      const want = path.resolve(projectWatch.folder);
      const key = current.folders.find((f) => path.resolve(f) === want);
      if (!key) return { ok: false, error: "Not one of its projects" };
      next = {
        ...next,
        projectWatch: {
          ...next.projectWatch,
          [key]: { ...projectWatchOf(next, key), ...projectWatch.watch },
        },
      };
    }
    return { ok: true, value: next };
  });
}

/** Turn a channel's CI or PR watcher on or off. */
export function setChannelWatch(
  root: string,
  id: string,
  watch: Partial<PlayChannel["watch"]>,
): Promise<PlayResult<PlayChannel>> {
  return updateChannel(root, id, { watch });
}

/** Delete a channel. Its conversations stay where they were stored. */
export async function removeChannel(root: string, id: string): Promise<PlayResult<PlayChannel>> {
  return withChannelsLock(root, async (): Promise<PlayResult<PlayChannel>> => {
    const channels = await readChannels(root);
    const current = channels.find((c) => c.id === id);
    if (!current) return { ok: false, error: "Unknown channel" };
    await writeChannels(
      root,
      channels.filter((c) => c.id !== id),
    );
    return { ok: true, value: current };
  });
}

/** Add one more project to a channel; `watch` sets its own watchers, else it uses the default. */
export function addChannelFolder(
  root: string,
  id: string,
  folder: string,
  watch?: Partial<PlayWatch>,
): Promise<PlayResult<PlayChannel>> {
  const parsedWatch = watchPatchSchema.optional().safeParse(watch);
  if (!parsedWatch.success) return Promise.resolve({ ok: false, error: "Invalid watchers" });
  return changeChannel(root, id, async (current) => {
    const folders = await withFolderAdded(current.folders, folder, PLAY_CHANNEL_FOLDERS_MAX, root);
    if (!folders.ok) return folders;
    // A parent folder replacing its children drops their descriptions, coders and watchers with them.
    const projectWatch = keptFor(folders.value, current.projectWatch);
    const added = folders.value[folders.value.length - 1];
    if (added && parsedWatch.data) projectWatch[added] = { ...current.watch, ...parsedWatch.data };
    return {
      ok: true,
      value: {
        ...current,
        folders: folders.value,
        about: keptFor(folders.value, current.about),
        jobs: jobsFor(folders.value, current.jobs),
        projectWatch,
      },
    };
  });
}

/** Take a project off a channel's list, with its description and coder. */
export function removeChannelFolder(
  root: string,
  id: string,
  folder: string,
): Promise<PlayResult<PlayChannel>> {
  return changeChannel(root, id, (current) => {
    const want = path.resolve(folder);
    if (!current.folders.some((f) => path.resolve(f) === want)) {
      return { ok: false, error: "Not one of its projects" };
    }
    const kept = current.folders.filter((f) => path.resolve(f) !== want);
    return {
      ok: true,
      value: {
        ...current,
        folders: kept,
        about: keptFor(kept, current.about),
        jobs: jobsFor(kept, current.jobs),
        projectWatch: keptFor(kept, current.projectWatch),
      },
    };
  });
}

/** Set a project's description, or clear it (null) so it's read again. */
export async function setChannelAbout(
  root: string,
  id: string,
  folder: string,
  text: string | null,
): Promise<PlayResult<PlayChannel>> {
  const clean = text === null ? null : text.trim();
  if (clean !== null && clean.length > PLAY_ABOUT_MAX) {
    return { ok: false, error: `Keep the description to ${PLAY_ABOUT_MAX} characters` };
  }
  return changeChannel(root, id, (current) => {
    const want = path.resolve(folder);
    const key = current.folders.find((f) => path.resolve(f) === want);
    if (!key) return { ok: false, error: "Not one of its projects" };
    const about = { ...current.about };
    if (clean === null) delete about[key];
    else about[key] = clean;
    return { ok: true, value: { ...current, about } };
  });
}

/** Projects of a channel with no description yet. */
export function unreadProjects(channel: PlayChannel): string[] {
  return channel.folders.filter((f) => channel.about[f] === undefined);
}

/** Record a job's fresh coder session in a channel, newest first. */
export function recordJob(
  root: string,
  id: string,
  record: PlayJobRecord,
): Promise<PlayResult<PlayChannel>> {
  return changeChannel(root, id, (current) => {
    const want = path.resolve(record.project);
    const key = current.folders.find((f) => path.resolve(f) === want);
    if (!key) return { ok: false, error: "Not one of its projects" };
    const rest = current.jobs.filter((j) => j.sessionPath !== record.sessionPath);
    const jobs = [{ ...record, project: key }, ...rest].slice(0, PLAY_JOBS_MAX);
    return { ok: true, value: { ...current, jobs } };
  });
}

/** Note when a job ended and how it went (one line), for the captain's work log. */
export function finishJob(
  root: string,
  id: string,
  sessionPath: string,
  outcome: string,
  endedAt: string,
): Promise<PlayResult<PlayChannel>> {
  return changeChannel(root, id, (current) => {
    const want = path.resolve(sessionPath);
    if (!current.jobs.some((j) => path.resolve(j.sessionPath) === want)) {
      return { ok: false, error: "Unknown job" };
    }
    const jobs = current.jobs.map((j) =>
      path.resolve(j.sessionPath) === want ? { ...j, endedAt, outcome } : j,
    );
    return { ok: true, value: { ...current, jobs } };
  });
}

/** Record the captain's conversation, so the channel reopens there. */
export function setChannelLeadSession(
  root: string,
  id: string,
  sessionPath: string,
): Promise<PlayResult<PlayChannel>> {
  return changeChannel(root, id, (current) => ({
    ok: true,
    value: { ...current, leadSessionPath: sessionPath },
  }));
}

/** The channel and project a conversation file is the coder session of, if any. */
export function coderThreadOf(
  channels: readonly PlayChannel[],
  sessionPath: string,
): { channel: PlayChannel; project: string } | undefined {
  const want = path.resolve(sessionPath);
  for (const channel of channels) {
    const job = channel.jobs.find((j) => path.resolve(j.sessionPath) === want);
    if (job) return { channel, project: job.project };
  }
  return undefined;
}
