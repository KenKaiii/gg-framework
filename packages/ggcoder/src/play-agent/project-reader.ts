import fs from "node:fs/promises";
import path from "node:path";
import { PLAY_ABOUT_MAX } from "@kenkaiiii/gg-engine/internal/core/play-channels.js";

/**
 * A channel's projects are described once, before its Lead starts: a small
 * read-only reader per project writes 2-3 lines about it, and the Lead gets
 * only those lines. Each reader is a transient session the host runs.
 */

/** Tools a reader has: it only looks. */
export { PROJECT_READER_TOOLS as READER_TOOLS } from "@kenkaiiii/gg-engine/internal/core/agent-session.js";
/** Turns a reader gets before it must answer. */
export const READER_MAX_TURNS = 6;
/** How long one reader runs before its project gets the fallback description. */
export const READER_TIMEOUT_MS = 90_000;
const READER_LINES = 3;
/** Characters in one line of a description: 20 projects' lines all sit in the Lead's prompt. */
const READER_LINE_MAX = 200;

export const READER_PROMPT = `You read one software project and describe it for a team lead who routes work to the right project. You never change anything.

Look quickly, in a few tool calls: the README, the manifest (package.json, Cargo.toml, pyproject.toml, go.mod or similar) and the top-level folders. Then reply with 2 or 3 short lines of plain text, no headings, bullets or markdown. Each line is one sentence under 150 characters:
1. What the project is and what it's for, in the words a user would use (for example "A desktop video editor for YouTube creators").
2. The main stack and where the main code lives.
3. Optionally, anything that tells it apart from similar projects.`;

/** The user turn a reader gets. */
export function readerTask(dir: string): string {
  return `Describe the project in ${dir}.`;
}

/** Runs one reader in `dir` and returns its final answer. */
export type ReaderRun = (dir: string, signal: AbortSignal) => Promise<string>;

/** A reader's answer, cut to at most 3 plain lines; "" when there's nothing usable. */
export function cleanAbout(text: string): string {
  const lines = text
    .replace(/```[\s\S]*?```/g, "")
    .split(/\r?\n/)
    .map((l) =>
      l
        .trim()
        .replace(/^(#+|[-*•]|\d+[.)])\s+/, "")
        .replace(/\*\*/g, "")
        .trim(),
    )
    .filter((l) => l.length > 0)
    .slice(0, READER_LINES)
    .map(shortLine);
  return lines.join("\n").slice(0, PLAY_ABOUT_MAX).trim();
}

/** A long line cut to its first sentence, or at a word, so it never ends mid-word. */
function shortLine(line: string): string {
  if (line.length <= READER_LINE_MAX) return line;
  const sentence = /^.+?[.!?](?=\s)/.exec(line)?.[0];
  if (sentence && sentence.length <= READER_LINE_MAX) return sentence;
  const cut = line.slice(0, READER_LINE_MAX - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > READER_LINE_MAX / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:]+$/, "")}…`;
}

const README_NAMES = ["README.md", "readme.md", "Readme.md", "README", "README.txt"];

/** The folder's name plus its README's first line of prose: used when a reader fails. */
export async function fallbackAbout(dir: string): Promise<string> {
  const name = path.basename(path.resolve(dir));
  for (const file of README_NAMES) {
    const raw = await fs.readFile(path.join(dir, file), "utf-8").catch(() => null);
    if (raw === null) continue;
    const line = raw
      .split(/\r?\n/)
      .map((l) => l.trim().replace(/^#+\s*/, ""))
      // Skip badges, images, HTML and a title that only repeats the name.
      .find(
        (l) => l.length > 0 && !/^(!\[|\[!\[|<)/.test(l) && l.toLowerCase() !== name.toLowerCase(),
      );
    if (line) return `${name}: ${line}`.slice(0, PLAY_ABOUT_MAX);
    break;
  }
  return name;
}

/** Describe one project: the reader's answer, or the fallback when it fails or runs too long. */
export async function describeProject(
  run: ReaderRun,
  dir: string,
  timeoutMs = READER_TIMEOUT_MS,
): Promise<string> {
  const abort = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<string>((resolve) => {
    timer = setTimeout(() => {
      abort.abort();
      resolve("");
    }, timeoutMs);
  });
  try {
    const answer = await Promise.race([run(dir, abort.signal).catch(() => ""), timeout]);
    const clean = cleanAbout(answer);
    if (clean) return clean;
  } finally {
    clearTimeout(timer);
  }
  return fallbackAbout(dir);
}

export interface ProjectReadersOptions {
  /** Readers running at once. */
  concurrency?: number;
  /** Describe one project; should not throw (describeProject never does). */
  read: (dir: string) => Promise<string>;
  /** Store a project's description. */
  save: (channelId: string, folder: string, text: string) => Promise<void>;
  /** The set of projects being read changed. */
  onChange: () => void;
  onError?: (error: unknown, channelId: string, folder: string) => void;
}

export interface ProjectReaders {
  /** Read these projects of a channel; ones already queued or running are skipped. */
  queue: (channelId: string, folders: readonly string[]) => void;
  /** A channel's projects waiting for or in a reader, in the order queued. */
  readingFor: (channelId: string) => string[];
  /** Resolves once nothing is queued or running. */
  idle: () => Promise<void>;
}

interface ReadTask {
  key: string;
  channelId: string;
  folder: string;
}

export function createProjectReaders(options: ProjectReadersOptions): ProjectReaders {
  const limit = Math.max(1, options.concurrency ?? 3);
  const waiting: ReadTask[] = [];
  const pending = new Map<string, ReadTask>();
  let running = 0;
  let idleWaiters: (() => void)[] = [];

  const settle = (): void => {
    if (running > 0 || waiting.length > 0) return;
    const waiters = idleWaiters;
    idleWaiters = [];
    for (const w of waiters) w();
  };

  const runTask = async (task: ReadTask): Promise<void> => {
    try {
      const text = await options.read(task.folder);
      await options.save(task.channelId, task.folder, text);
    } catch (error) {
      options.onError?.(error, task.channelId, task.folder);
    } finally {
      running--;
      pending.delete(task.key);
      options.onChange();
      pump();
      settle();
    }
  };

  const pump = (): void => {
    while (running < limit && waiting.length > 0) {
      const task = waiting.shift();
      if (!task) break;
      running++;
      void runTask(task);
    }
  };

  return {
    queue(channelId, folders) {
      let added = false;
      for (const folder of folders) {
        const key = `${channelId}\0${path.resolve(folder)}`;
        if (pending.has(key)) continue;
        const task = { key, channelId, folder };
        pending.set(key, task);
        waiting.push(task);
        added = true;
      }
      if (!added) return;
      options.onChange();
      pump();
    },
    readingFor(channelId) {
      return [...pending.values()].filter((t) => t.channelId === channelId).map((t) => t.folder);
    },
    idle() {
      if (running === 0 && waiting.length === 0) return Promise.resolve();
      return new Promise((resolve) => idleWaiters.push(resolve));
    },
  };
}
