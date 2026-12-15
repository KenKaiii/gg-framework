import fs from "node:fs/promises";
import path from "node:path";

import {
  CHAT_AGENT_IDS,
  CHAT_FOLDER_NAME,
  chatAgentSessionsDir,
  sessionsDirForChatAgent,
} from "./chat-agents/index.js";
import {
  formatRelativeTime,
  listForeignSessions,
  listRecentSessions,
  type RecentSession,
} from "@kenkaiiii/gg-engine/internal/core/project-discovery.js";
import { SessionManager } from "@kenkaiiii/gg-engine/internal/core/session-manager.js";
import { MOTION_SESSIONS_QUERY, motionSessionsDir } from "./motion-agent/motion-agent.js";

const CODING_SESSION_LIMIT = 5;
const CHAT_SESSION_LIMIT = 30;
const MOTION_SESSION_LIMIT = 30;
/** Foreign rows are additive, so keep them a short tail under the native list. */
const FOREIGN_SESSION_LIMIT = 5;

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

/**
 * List coding or chat sessions using the caps exposed by the gg-app sidecar.
 *
 * `homeDir` only exists so tests can point the Claude Code / Codex lookup at a
 * fixture home; production always uses the real one.
 */
export async function listSidecarSessions(
  cwd: string,
  requestedAgent: string | null,
  coderSessionsDir: string,
  homeDir?: string,
  /** The project's GG-made worktrees: their conversations are listed with it. */
  worktreeCwds: readonly string[] = [],
  hidden?: HiddenSessions,
): Promise<SidecarSession[]> {
  if (requestedAgent === MOTION_SESSIONS_QUERY) {
    return listRecentSessions(cwd, MOTION_SESSION_LIMIT, motionSessionsDir(coderSessionsDir));
  }
  if (requestedAgent !== "all") {
    // Chat agents have their own private stores; only the coding list (no
    // requested agent) shares a cwd with Claude Code and Codex.
    if (requestedAgent) {
      const sessions = await listChatSessions(
        cwd,
        sessionsDirForChatAgent(coderSessionsDir, requestedAgent),
      );
      return sessions.slice(0, CHAT_SESSION_LIMIT);
    }
    return listCodingSessions(cwd, coderSessionsDir, homeDir, worktreeCwds, hidden);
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
 * GG Coder's own sessions for this project plus any Claude Code / Codex
 * transcripts recorded against the same cwd.
 *
 * The project picker already surfaces those stores, so a project can appear
 * *because* it has Claude Code history and then show an empty session list.
 * Foreign rows close that gap; the app imports one on click and opens it.
 *
 * A foreign store being slow or unreadable must never empty the native list,
 * so its failure degrades to "no foreign rows".
 */
async function listCodingSessions(
  cwd: string,
  coderSessionsDir: string,
  homeDir?: string,
  worktreeCwds: readonly string[] = [],
  hidden?: HiddenSessions,
): Promise<SidecarSession[]> {
  const [native, foreign] = await Promise.all([
    listRecentSessions(
      cwd,
      CODING_SESSION_LIMIT + (hidden?.size ?? 0),
      coderSessionsDir,
      worktreeCwds,
    ),
    listForeignSessions(cwd, FOREIGN_SESSION_LIMIT, homeDir).catch(() => []),
  ]);
  // Native first: a session already resumable here beats one that needs an
  // import, even when the foreign transcript is a little newer.
  return [...visible(native, hidden).slice(0, CODING_SESSION_LIMIT), ...foreign];
}

/** The most one page of a project's sessions may hold ("Show more" steps up to it). */
export const MAX_SESSION_PAGE = 100;

/** One page of a project's coding sessions, and whether there are older ones. */
export interface SessionPage {
  sessions: SidecarSession[];
  hasMore: boolean;
}

/**
 * A project's newest `limit` coding sessions (native first, then Claude Code /
 * Codex), or with `query`, every saved one whose title matches it. Search reads
 * the per-folder summary index, so it covers the whole history cheaply.
 */
export async function pageProjectSessions(
  cwd: string,
  coderSessionsDir: string,
  options: { limit: number; query?: string; hidden?: HiddenSessions },
  homeDir?: string,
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
      homeDir,
      worktreeCwds,
      hidden,
    );
  // One past the page tells whether there's more.
  const [native, foreign] = await Promise.all([
    listRecentSessions(cwd, limit + 1 + (hidden?.size ?? 0), coderSessionsDir, worktreeCwds),
    listForeignSessions(cwd, limit + 1, homeDir).catch(() => []),
  ]);
  const all = [...visible(native, hidden).slice(0, limit + 1), ...foreign];
  return { sessions: all.slice(0, limit), hasMore: all.length > limit };
}

async function searchProjectSessions(
  cwd: string,
  coderSessionsDir: string,
  query: string,
  limit: number,
  homeDir: string | undefined,
  worktreeCwds: readonly string[],
  hidden?: HiddenSessions,
): Promise<SessionPage> {
  const manager = new SessionManager(coderSessionsDir);
  const [groups, foreign] = await Promise.all([
    Promise.all([cwd, ...worktreeCwds].map((dir) => manager.listSummaries(dir).catch(() => []))),
    listForeignSessions(cwd, MAX_SESSION_PAGE, homeDir).catch(() => []),
  ]);
  const matches = (title: string | undefined): boolean =>
    (title ?? "").toLowerCase().includes(query);
  const native: SidecarSession[] = groups
    .flat()
    .filter((s) => s.hasMessages && matches(s.preview))
    .sort((a, b) => Date.parse(b.lastActivity) - Date.parse(a.lastActivity))
    .map((s) => ({
      id: s.id,
      conversationId: s.conversationId,
      path: s.path,
      preview: s.preview ?? "",
      lastActiveDisplay: formatRelativeTime(Date.parse(s.lastActivity) || 0),
      lastActiveMs: Date.parse(s.lastActivity) || 0,
      createdMs: Date.parse(s.timestamp) || 0,
      // The summary read stops early, so it has no exact count.
      messageCount: 0,
    }));
  const all = [...visible(native, hidden), ...foreign.filter((s) => matches(s.preview))];
  return { sessions: all.slice(0, limit), hasMore: all.length > limit };
}
