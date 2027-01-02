import { stat } from "node:fs/promises";
import type http from "node:http";
import path from "node:path";
import { playRoot } from "@kenkaiiii/gg-engine/internal/core/play-store.js";
import {
  addChannelFolder,
  createChannel,
  playChannelDir,
  readChannels,
  removeChannel,
  removeChannelFolder,
  setChannelAbout,
  unreadProjects,
  updateChannel,
} from "@kenkaiiii/gg-engine/internal/core/play-channels.js";
import type { AskUserPrompt } from "@kenkaiiii/gg-engine/internal/core/ask-user.js";
import type {
  PlayChannel,
  PlayMemory,
  PlayChannelState,
  PlayChannelUpdateInput,
  PlayCoderState,
  PlayCoderStatus,
  PlayRequest,
  PlayState,
} from "@kenkaiiii/gg-protocol";
import { daemonJson, daemonReadBody } from "./http.js";
import type { PlayMail } from "./play-mail.js";
import type { CaptainMemoryChange, CaptainMemoryStore } from "../play-agent/captain-memory.js";

/** What Play needs from a live session in the daemon. */
export interface PlayLiveSession {
  id: string;
  sessionPath: () => string | undefined;
  isBusy: () => boolean;
  awaitsUser: () => boolean;
  /** The channel it belongs to: its captain, or one of its coders. */
  playChannelId: string | null;
  /** Set on a coder: the project it codes in. */
  playProject: string | null;
  openAsks: () => AskUserPrompt[];
  /** Answer one open question; false when it isn't open any more. */
  answerAsk: (askId: string, answers: Record<string, string | string[]>) => boolean;
}

export interface PlayRoutesDeps {
  agentDir: string;
  sessions: () => Iterable<PlayLiveSession>;
  mail: Pick<PlayMail, "coder">;
  /** Captains' memory: listed and deleted from the app, removed with its channel. */
  memory?: Pick<CaptainMemoryStore, "snapshot" | "forget" | "removeChannel" | "scopeOfId">;
  /** The user deleted a memory: windows refresh, and captains that rely on it hear. */
  memoryChanged?: (change: CaptainMemoryChange, deleted: PlayMemory) => void;
  /** The channels or their work changed: tell every window. */
  changed: () => void;
  /** A channel's projects or their descriptions changed: its captain hears about it. */
  projectsChanged?: (channelId: string) => void;
  /** Read these projects of a channel and save their descriptions (new ones, or a refresh). */
  readProjects?: (channelId: string, folders: readonly string[]) => void;
  /** A channel's projects in a reader right now. */
  readingFor?: (channelId: string) => string[];
}

function samePath(a: string, b: string): boolean {
  return path.resolve(a) === path.resolve(b);
}

const STATUS_WORDS: Record<PlayCoderStatus, string> = {
  queued: "a job waiting",
  working: "working",
  asking: "asking the user",
};

/** A channel's projects with each coder's state, as the captain reads them from channel_status. */
export function describeChannel(channel: PlayChannelState): string {
  if (channel.folders.length === 0) return "No projects yet. Add some with add_folders.";
  return channel.folders
    .map((f) => {
      const coder = channel.coders.find((c) => c.project === f);
      const about = channel.about[f]?.split("\n")[0]?.trim();
      const state = coder ? STATUS_WORDS[coder.status] : "no job";
      const extra = [
        coder ? `on "${coder.title}"` : "",
        coder && coder.queued > 0 && coder.status !== "queued" ? `${coder.queued} waiting` : "",
      ].filter(Boolean);
      return `- ${path.basename(f)} (${f})${about ? `: ${about}` : ""}\n  coder: ${state}${extra.length > 0 ? ` (${extra.join(", ")})` : ""}`;
    })
    .join("\n");
}

/** Every channel with its captain's and coders' live status, and every open question in them. */
export async function buildPlayState(deps: PlayRoutesDeps): Promise<PlayState> {
  const live = [...deps.sessions()];
  const channels = await readChannels(playRoot(deps.agentDir));
  // Only live coders: a job running in the project, or one waiting there.
  const coderOf = (c: PlayChannel, project: string): PlayCoderState | null => {
    const mail = deps.mail.coder(c.id, project);
    if (!mail.running && mail.queued === 0) return carryingOn(c, project);
    const s = mail.sessionId ? live.find((l) => l.id === mail.sessionId) : undefined;
    const status: PlayCoderStatus = s?.awaitsUser()
      ? "asking"
      : mail.running
        ? "working"
        : "queued";
    const sessionPath = mail.running ? (mail.sessionPath ?? s?.sessionPath() ?? null) : null;
    return { project, sessionPath, title: mail.title ?? "Job", status, queued: mail.queued };
  };
  // A coder whose job ended yet runs on (a late approval, or the user typing in it) or still asks.
  const carryingOn = (c: PlayChannel, project: string): PlayCoderState | null => {
    const s = live.find(
      (l) =>
        l.playChannelId === c.id &&
        l.playProject !== null &&
        samePath(l.playProject, project) &&
        (l.isBusy() || l.awaitsUser() || l.openAsks().length > 0),
    );
    if (!s) return null;
    const sessionPath = s.sessionPath() ?? null;
    const job = [...c.jobs].reverse().find((j) => j.sessionPath === sessionPath);
    const status: PlayCoderStatus =
      s.awaitsUser() || (!s.isBusy() && s.openAsks().length > 0) ? "asking" : "working";
    return { project, sessionPath, title: job?.title ?? "Job", status, queued: 0 };
  };
  const channelStates = await Promise.all(
    channels.map(async (c): Promise<PlayChannelState> => {
      const { jobs, ...rest } = c;
      const coders = c.folders.flatMap((f) => coderOf(c, f) ?? []);
      const lead = live.find((s) => s.playChannelId === c.id && s.playProject === null);
      // A new captain may not have saved its first turn yet.
      const file = lead?.sessionPath() ?? c.leadSessionPath;
      const captain = file
        ? await stat(file).then(
            (s) => s.mtimeMs,
            () => 0,
          )
        : 0;
      let lastActiveMs = Math.max(Date.parse(c.createdAt) || 0, captain);
      for (const job of jobs) {
        lastActiveMs = Math.max(
          lastActiveMs,
          Date.parse(job.startedAt) || 0,
          job.endedAt ? Date.parse(job.endedAt) || 0 : 0,
        );
      }
      const asking = coders.some((k) => k.status === "asking") || (lead?.awaitsUser() ?? false);
      const working = coders.some((k) => k.status === "working") || (lead?.isBusy() ?? false);
      const inReader = new Set(deps.readingFor?.(c.id).map((f) => path.resolve(f)) ?? []);
      const unread = new Set(unreadProjects(c));
      return {
        ...rest,
        lastActiveMs,
        coders,
        dir: playChannelDir(deps.agentDir, c.id),
        status: asking ? "asking" : working ? "working" : "idle",
        reading: c.folders.filter((f) => unread.has(f) || inReader.has(path.resolve(f))),
      };
    }),
  );
  const requests: PlayRequest[] = live.flatMap((s) =>
    s.playChannelId
      ? s.openAsks().map((ask) => ({
          sessionId: s.id,
          channelId: s.playChannelId as string,
          project: s.playProject,
          sessionPath: s.sessionPath() ?? null,
          ...(ask.requestAt ? { requestAt: ask.requestAt } : {}),
          askId: ask.id,
          questions: ask.questions,
        }))
      : [],
  );
  return { channels: channelStates, requests };
}

function parse(raw: string): Record<string, unknown> | null {
  try {
    const value: unknown = raw ? JSON.parse(raw) : {};
    return typeof value === "object" && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function answersOf(value: unknown): Record<string, string | string[]> {
  const answers: Record<string, string | string[]> = {};
  if (typeof value !== "object" || value === null) return answers;
  for (const [key, v] of Object.entries(value)) {
    if (typeof v === "string") answers[key] = v;
    else if (Array.isArray(v) && v.every((x) => typeof x === "string"))
      answers[key] = v as string[];
  }
  return answers;
}

const CHANNEL_PATH = /^\/play\/channels\/([^/?]+)$/;
const FOLDERS_PATH = /^\/play\/channels\/([^/?]+)\/folders$/;
const ABOUT_PATH = /^\/play\/channels\/([^/?]+)\/about(\/refresh)?$/;
const MEMORY_PATH = /^\/play\/channels\/([^/?]+)\/memory(?:\/([^/?]+))?$/;

function watchOf(value: unknown): PlayChannelUpdateInput["watch"] | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { ci, pr } = value as Record<string, unknown>;
  return {
    ...(typeof ci === "boolean" ? { ci } : {}),
    ...(typeof pr === "boolean" ? { pr } : {}),
  };
}

/** Allowed-step switches from a body; null when it isn't an object of booleans. */
function allowStepsOf(value: unknown): PlayChannelUpdateInput["allowSteps"] | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.some(([, on]) => typeof on !== "boolean")) return null;
  return Object.fromEntries(entries) as PlayChannelUpdateInput["allowSteps"];
}

function projectWatchOf(value: unknown): PlayChannelUpdateInput["projectWatch"] | null {
  if (typeof value !== "object" || value === null) return null;
  const { folder, watch } = value as Record<string, unknown>;
  const parsed = watchOf(watch);
  return typeof folder === "string" && folder && parsed ? { folder, watch: parsed } : null;
}

/** Play's daemon-level routes: state, channels, their projects, and answering requests. */
export function handlePlayRoutes(
  deps: PlayRoutesDeps,
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: string,
  method: string,
): boolean {
  if (!url.startsWith("/play")) return false;
  const root = playRoot(deps.agentDir);
  const fail = (error: unknown): void =>
    daemonJson(res, 500, { error: error instanceof Error ? error.message : String(error) });
  const withBody = (handle: (body: Record<string, unknown>) => Promise<void>): void => {
    void daemonReadBody(req, res).then(async (raw) => {
      if (raw === null) return;
      const body = parse(raw);
      if (!body) {
        daemonJson(res, 400, { error: "invalid JSON body" });
        return;
      }
      await handle(body).catch(fail);
    });
  };

  if (method === "GET" && url === "/play") {
    void buildPlayState(deps).then((state) => daemonJson(res, 200, state), fail);
    return true;
  }
  if (method === "POST" && url === "/play/channels") {
    withBody(async (body) => {
      const made = await createChannel(root, {
        name: typeof body.name === "string" ? body.name : "",
      });
      if (!made.ok) {
        daemonJson(res, 400, { error: made.error });
        return;
      }
      deps.changed();
      daemonJson(res, 200, { channel: made.value });
    });
    return true;
  }
  const channelMatch = CHANNEL_PATH.exec(url);
  if (channelMatch && (method === "PATCH" || method === "DELETE")) {
    const id = decodeURIComponent(channelMatch[1] ?? "");
    if (method === "DELETE") {
      void removeChannel(root, id)
        .then(async (removed) => {
          if (!removed.ok) {
            daemonJson(res, 404, { error: removed.error });
            return;
          }
          // Channel ids are name slugs: a later channel with this name mustn't inherit its memory.
          await deps.memory?.removeChannel(id);
          deps.changed();
          daemonJson(res, 200, { ok: true });
        }, fail)
        .catch(fail);
      return true;
    }
    withBody(async (body) => {
      const watch = watchOf(body.watch);
      const projectWatch = projectWatchOf(body.projectWatch);
      if (body.projectWatch !== undefined && !projectWatch) {
        daemonJson(res, 400, { error: "projectWatch needs a folder and its watchers" });
        return;
      }
      const allowSteps = allowStepsOf(body.allowSteps);
      if (body.allowSteps !== undefined && !allowSteps) {
        daemonJson(res, 400, { error: "allowSteps needs a true or false for each kind" });
        return;
      }
      const updated = await updateChannel(root, id, {
        ...(typeof body.name === "string" ? { name: body.name } : {}),
        ...(watch ? { watch } : {}),
        ...(projectWatch ? { projectWatch } : {}),
        ...(allowSteps ? { allowSteps } : {}),
      });
      if (!updated.ok) {
        daemonJson(res, updated.error === "Unknown channel" ? 404 : 400, { error: updated.error });
        return;
      }
      deps.changed();
      daemonJson(res, 200, { channel: updated.value });
    });
    return true;
  }
  const foldersMatch = FOLDERS_PATH.exec(url);
  if (foldersMatch && (method === "POST" || method === "DELETE")) {
    const id = decodeURIComponent(foldersMatch[1] ?? "");
    withBody(async (body) => {
      const folder = typeof body.path === "string" ? body.path : "";
      const changed =
        method === "POST"
          ? await addChannelFolder(root, id, folder, watchOf(body.watch))
          : await removeChannelFolder(root, id, folder);
      if (!changed.ok) {
        daemonJson(res, changed.error === "Unknown channel" ? 404 : 400, { error: changed.error });
        return;
      }
      // A new project is read first; its captain hears once it's described.
      if (method === "POST") deps.readProjects?.(id, unreadProjects(changed.value));
      else deps.projectsChanged?.(id);
      deps.changed();
      daemonJson(res, 200, { folders: changed.value.folders });
    });
    return true;
  }
  const aboutMatch = ABOUT_PATH.exec(url);
  const refresh = aboutMatch?.[2] !== undefined;
  if (aboutMatch && ((refresh && method === "POST") || (!refresh && method === "PUT"))) {
    const id = decodeURIComponent(aboutMatch[1] ?? "");
    withBody(async (body) => {
      const folder = typeof body.folder === "string" ? body.folder : "";
      const channel = (await readChannels(root)).find((c) => c.id === id);
      if (!channel) {
        daemonJson(res, 404, { error: "Unknown channel" });
        return;
      }
      const key = channel.folders.find((f) => samePath(f, folder || "."));
      if (!folder || !key) {
        daemonJson(res, 400, { error: "Not one of its projects" });
        return;
      }
      if (refresh) {
        deps.readProjects?.(id, [key]);
        deps.changed();
        daemonJson(res, 200, { ok: true });
        return;
      }
      const text = typeof body.text === "string" ? body.text.trim() : "";
      if (!text) {
        daemonJson(res, 400, { error: "Write a description, or refresh it to read it again" });
        return;
      }
      const set = await setChannelAbout(root, id, key, text);
      if (!set.ok) {
        daemonJson(res, 400, { error: set.error });
        return;
      }
      deps.projectsChanged?.(id);
      deps.changed();
      daemonJson(res, 200, { about: set.value.about });
    });
    return true;
  }
  const memoryMatch = MEMORY_PATH.exec(url);
  const memory = deps.memory;
  if (memoryMatch && memory) {
    const id = decodeURIComponent(memoryMatch[1] ?? "");
    const memoryId = memoryMatch[2] === undefined ? null : decodeURIComponent(memoryMatch[2]);
    if (method === "GET" && memoryId === null) {
      void (async () => {
        if (!(await readChannels(root)).some((c) => c.id === id)) {
          daemonJson(res, 404, { error: "Unknown channel" });
          return;
        }
        daemonJson(res, 200, await memory.snapshot(id));
      })().catch(fail);
      return true;
    }
    if (method === "DELETE" && memoryId !== null) {
      void (async () => {
        if (!(await readChannels(root)).some((c) => c.id === id)) {
          daemonJson(res, 404, { error: "Unknown channel" });
          return;
        }
        const scope = memory.scopeOfId(id, memoryId);
        const forgot = await memory.forget(scope, memoryId);
        if (!forgot.ok) {
          daemonJson(res, 404, { error: forgot.error });
          return;
        }
        deps.memoryChanged?.({ channelId: id, shared: scope === "shared" }, forgot.memory);
        daemonJson(res, 200, { ok: true });
      })().catch(fail);
      return true;
    }
  }
  if (method === "POST" && url === "/play/answer") {
    withBody(async (body) => {
      const sessionId = typeof body.sessionId === "string" ? body.sessionId : "";
      const askId = typeof body.askId === "string" ? body.askId : "";
      const session = [...deps.sessions()].find((s) => s.id === sessionId);
      if (!session?.playChannelId) {
        daemonJson(res, 404, { error: "unknown session" });
        return;
      }
      if (!session.answerAsk(askId, answersOf(body.answers))) {
        daemonJson(res, 409, { error: "no question is awaiting an answer" });
        return;
      }
      deps.changed();
      daemonJson(res, 200, { ok: true });
    });
    return true;
  }
  daemonJson(res, 404, { error: "unknown play route" });
  return true;
}
