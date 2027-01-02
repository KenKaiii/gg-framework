import fs from "node:fs/promises";
import path from "node:path";

import {
  CHAT_AGENT_IDS,
  CHAT_FOLDER_NAME,
  chatAgentSessionsDir,
  sessionsDirForChatAgent,
} from "./chat-agents/index.js";
import {
  listRecentSessions,
  type RecentSession,
} from "@kenkaiiii/gg-engine/internal/core/project-discovery.js";
import { withWorktreeBranches } from "./app-sidecar/worktrees.js";
import { MOTION_SESSIONS_QUERY, motionSessionsDir } from "./motion-agent/motion-agent.js";

const CODING_SESSION_LIMIT = 5;
const CHAT_SESSION_LIMIT = 30;
const MOTION_SESSION_LIMIT = 30;

export type SidecarSession = RecentSession;

/** Conversation files a project's list leaves out (Play's teammate jobs), by resolved path. */
export type HiddenSessions = ReadonlySet<string>;

function visible<T extends { path: string }>(sessions: T[], hidden?: HiddenSessions): T[] {
  return hidden && hidden.size > 0
    ? sessions.filter((s) => !hidden.has(path.resolve(s.path)))
    : sessions;
}

/** Chats from before the GG Chat folder were saved against the projects root itself. */
function chatListingCwds(cwd: string): string[] {
  return path.basename(cwd) === CHAT_FOLDER_NAME ? [cwd, path.dirname(cwd)] : [cwd];
}

async function listChatSessions(cwd: string, sessionsDir: string): Promise<RecentSession[]> {
  const groups = await Promise.all(
    chatListingCwds(cwd).map((dir) => listRecentSessions(dir, CHAT_SESSION_LIMIT, sessionsDir)),
  );
  return groups.flat();
}

/** List coding or chat sessions using the caps exposed by the gg-app sidecar. */
export async function listSidecarSessions(
  cwd: string,
  requestedAgent: string | null,
  coderSessionsDir: string,
  /** The project's GG-made worktrees: their conversations are listed with it. */
  worktreeCwds: readonly string[] = [],
  hidden?: HiddenSessions,
): Promise<SidecarSession[]> {
  if (requestedAgent === MOTION_SESSIONS_QUERY) {
    return listRecentSessions(cwd, MOTION_SESSION_LIMIT, motionSessionsDir(coderSessionsDir));
  }
  if (requestedAgent !== "all") {
    if (requestedAgent) {
      const sessions = await listChatSessions(
        cwd,
        sessionsDirForChatAgent(coderSessionsDir, requestedAgent),
      );
      return sessions.slice(0, CHAT_SESSION_LIMIT);
    }
    return listCodingSessions(cwd, coderSessionsDir, worktreeCwds, hidden);
  }

  const groups = await Promise.all(
    CHAT_AGENT_IDS.map(async (agentId) => {
      const sessions = await listChatSessions(cwd, chatAgentSessionsDir(coderSessionsDir, agentId));
      return sessions.map((session) => ({ ...session, chatAgent: agentId }));
    }),
  );
  const dated = await Promise.all(
    groups.flat().map(async (session) => ({
      session,
      mtime: await fs
        .stat(session.path)
        .then((stat) => stat.mtimeMs)
        .catch(() => 0),
    })),
  );
  return dated
    .sort((left, right) => right.mtime - left.mtime)
    .slice(0, CHAT_SESSION_LIMIT)
    .map(({ session }) => session);
}

/**
 * GG Coder's own sessions for this project. Claude Code / Codex transcripts are
 * left out: listing them made each click import a fresh duplicate copy.
 */
async function listCodingSessions(
  cwd: string,
  coderSessionsDir: string,
  worktreeCwds: readonly string[] = [],
  hidden?: HiddenSessions,
): Promise<SidecarSession[]> {
  const native = await listRecentSessions(
    cwd,
    CODING_SESSION_LIMIT + (hidden?.size ?? 0),
    coderSessionsDir,
    worktreeCwds,
  );
  return visible(native, hidden).slice(0, CODING_SESSION_LIMIT);
}

/** The most one page of a project's sessions may hold ("Show more" steps up to it). */
export const MAX_SESSION_PAGE = 100;

/** One page of a project's coding sessions, and whether there are older ones. */
export interface SessionPage {
  sessions: SidecarSession[];
  hasMore: boolean;
}

/**
 * A project's newest `limit` coding sessions, or with `query`, every saved one
 * whose title matches it. Search reads
 * the per-folder summary index, so it covers the whole history cheaply.
 */
export async function pageProjectSessions(
  cwd: string,
  coderSessionsDir: string,
  options: {
    limit: number;
    query?: string;
    hidden?: HiddenSessions;
    worktrees?: readonly { path: string; branch: string | null }[];
  },
  worktreeCwds: readonly string[] = [],
): Promise<SessionPage> {
  const limit = Math.min(MAX_SESSION_PAGE, Math.max(1, Math.floor(options.limit) || 1));
  const query = options.query?.trim().toLowerCase();
  const hidden = options.hidden;
  if (query)
    return searchProjectSessions(
      cwd,
      coderSessionsDir,
      query,
      limit,
      worktreeCwds,
      options.worktrees ?? [],
      hidden,
    );
  // One past the page tells whether there's more.
  const native = await listRecentSessions(
    cwd,
    limit + 1 + (hidden?.size ?? 0),
    coderSessionsDir,
    worktreeCwds,
  );
  const all = visible(native, hidden).slice(0, limit + 1);
  return { sessions: all.slice(0, limit), hasMore: all.length > limit };
}

async function searchProjectSessions(
  cwd: string,
  coderSessionsDir: string,
  query: string,
  limit: number,
  worktreeCwds: readonly string[],
  worktrees: readonly { path: string; branch: string | null }[],
  hidden?: HiddenSessions,
): Promise<SessionPage> {
  // Search the incremental Recents index before the page cut, after continuation deduplication.
  const native = await listRecentSessions(
    cwd,
    Number.MAX_SAFE_INTEGER,
    coderSessionsDir,
    worktreeCwds,
  );
  const rows = withWorktreeBranches(visible(native, hidden), worktrees, coderSessionsDir);
  const all = rows.filter((s) => {
    if (/^#\d+$/.test(query))
      return (
        s.references?.includes(Number(query.slice(1))) ||
        [...s.preview.matchAll(/#(\d+)\b/g)].some((m) => m[0] === query)
      );
    const status =
      s.lastRun === "failed"
        ? "failed"
        : s.lastRun === "aborted" || s.lastRun === "unfinished"
          ? "stopped"
          : "done";
    return (
      status === query ||
      (status === "done" && query === "completed") ||
      [s.preview, s.branch, s.recordedBranch].some((v) => v?.toLowerCase().includes(query))
    );
  });
  return { sessions: all.slice(0, limit), hasMore: all.length > limit };
}
