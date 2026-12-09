import type http from "node:http";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline";
import {
  SessionManager,
  type LabelEntry,
} from "@kenkaiiii/gg-engine/internal/core/session-manager.js";
import {
  isSessionPath,
  isSessionTempPath,
  openSessionReadStream,
  plainSessionPath,
  sessionGroupPaths,
} from "@kenkaiiii/gg-engine/internal/core/session-storage.js";
import { readBody, json } from "./http.js";

/** The longest title a rename keeps, the same cap the session lists apply. */
export const SESSION_TITLE_MAX = 80;

/** A session open in a window right now. */
export interface LiveSessionFile {
  readonly path: string | undefined;
  /** Retitle it through the live session, so its own writes keep the name. */
  readonly rename: (title: string) => Promise<void>;
}

export interface SessionFileContext {
  /** `~/.gg`: every session store lives under it, and nothing outside is touched. */
  readonly agentDir: string;
  readonly liveSessions: () => readonly LiveSessionFile[];
}

interface Identity {
  readonly id: string;
  readonly conversationId: string;
}

async function realOrNull(p: string): Promise<string | null> {
  try {
    return await fs.realpath(p);
  } catch {
    return null;
  }
}

/** The first line of a session file, when it is a session header. */
async function readIdentity(file: string): Promise<Identity | null> {
  try {
    const { stream, close } = await openSessionReadStream(file);
    const rl = createInterface({ input: stream, crlfDelay: Infinity });
    try {
      for await (const line of rl) {
        const head = JSON.parse(line) as { type?: string; id?: string; conversationId?: string };
        if (head.type !== "session" || typeof head.id !== "string") return null;
        return { id: head.id, conversationId: head.conversationId ?? head.id };
      }
    } finally {
      rl.close();
      close();
    }
  } catch {
    // Unreadable or not JSON: not a session we can act on.
  }
  return null;
}

/**
 * A session file the app may change: inside `~/.gg` (after resolving links),
 * named like a session, and starting with a session header. Anything else is
 * refused, so a request can never reach another file.
 */
export async function checkedSessionFile(
  raw: unknown,
  agentDir: string,
): Promise<{ file: string; identity: Identity } | null> {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const file = await realOrNull(path.resolve(raw));
  const root = await realOrNull(agentDir);
  if (!file || !root || !file.startsWith(root + path.sep)) return null;
  if (!isSessionPath(file) || isSessionTempPath(file)) return null;
  const identity = await readIdentity(file);
  return identity ? { file, identity } : null;
}

const sameFile = (a: string, b: string): boolean =>
  path.resolve(plainSessionPath(a)) === path.resolve(plainSessionPath(b));

/** Every checkpoint of one conversation in its folder (compaction starts a new file). */
async function conversationFiles(file: string, conversationId: string): Promise<string[]> {
  const dir = path.dirname(file);
  const names = await fs.readdir(dir).catch(() => [] as string[]);
  const out = new Set<string>();
  for (const name of names) {
    const full = path.join(dir, name);
    if (!isSessionPath(full) || isSessionTempPath(full)) continue;
    const identity = await readIdentity(full);
    if (identity?.conversationId === conversationId) out.add(plainSessionPath(full));
  }
  out.add(plainSessionPath(file));
  return Array.from(out);
}

async function exists(p: string): Promise<boolean> {
  return fs.lstat(p).then(
    () => true,
    () => false,
  );
}

/**
 * Move a conversation's files (every checkpoint, its archive and its saved
 * images) into `~/.gg/trash/sessions/<when>-<id>/`, so a delete can be undone
 * by moving them back. Returns the folder they went to.
 */
export async function trashConversation(
  file: string,
  identity: Identity,
  agentDir: string,
): Promise<string> {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const dest = path.join(agentDir, "trash", "sessions", `${stamp}-${identity.id.slice(0, 8)}`);
  await fs.mkdir(dest, { recursive: true });
  for (const plain of await conversationFiles(file, identity.conversationId)) {
    const { plainPath, archivePath, assetsPath } = sessionGroupPaths(plain);
    for (const src of [plainPath, archivePath, assetsPath]) {
      if (await exists(src)) await fs.rename(src, path.join(dest, path.basename(src)));
    }
  }
  return dest;
}

/** Collapse a typed title to one trimmed line within the cap; null when empty. */
export function cleanTitle(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const title = Array.from(raw.replace(/\s+/g, " ").trim()).slice(0, SESSION_TITLE_MAX).join("");
  return title || null;
}

export function labelEntry(title: string): LabelEntry {
  return {
    type: "label",
    id: crypto.randomUUID(),
    parentId: null,
    timestamp: new Date().toISOString(),
    label: title,
  };
}

/**
 * Daemon-level routes for a listed session's file, open or not:
 * `POST /sessions/rename` {path, title} and `POST /sessions/trash` {path}.
 * Trash refuses a conversation that is open in a window.
 */
export function handleSessionFileRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: string,
  method: string,
  ctx: SessionFileContext,
): boolean {
  if (method !== "POST" || (url !== "/sessions/rename" && url !== "/sessions/trash")) return false;
  void readBody(req, res).then(async (raw) => {
    if (raw === null) return;
    let body: { path?: unknown; title?: unknown };
    try {
      body = JSON.parse(raw) as { path?: unknown; title?: unknown };
    } catch {
      json(res, 400, { error: "invalid JSON body" });
      return;
    }
    try {
      const target = await checkedSessionFile(body.path, ctx.agentDir);
      if (!target) {
        json(res, 400, { error: "Not a session file GG Coder can change." });
        return;
      }
      // Compared by real path, like the target, so a link in the way can't hide a match.
      const live = await Promise.all(
        ctx.liveSessions().map(async (s) => ({
          ...s,
          path: s.path ? ((await realOrNull(path.resolve(s.path))) ?? s.path) : undefined,
        })),
      );
      if (url === "/sessions/rename") {
        const title = cleanTitle(body.title);
        if (!title) {
          json(res, 400, { error: "A title is required." });
          return;
        }
        const open = live.find((s) => s.path && sameFile(s.path, target.file));
        if (open) await open.rename(title);
        else
          await new SessionManager(path.dirname(target.file)).appendEntry(
            target.file,
            labelEntry(title),
          );
        json(res, 200, { title });
        return;
      }
      for (const s of live) {
        if (!s.path) continue;
        const identity = await readIdentity(s.path);
        if (
          sameFile(s.path, target.file) ||
          identity?.conversationId === target.identity.conversationId
        ) {
          json(res, 409, { error: "This session is open in a window. Close it first." });
          return;
        }
      }
      const trashedTo = await trashConversation(target.file, target.identity, ctx.agentDir);
      json(res, 200, { trashedTo });
    } catch (err) {
      json(res, 500, { error: err instanceof Error ? err.message : String(err) });
    }
  });
  return true;
}
