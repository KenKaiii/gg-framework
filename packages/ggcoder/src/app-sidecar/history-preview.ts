import { open } from "node:fs/promises";
import path from "node:path";
import type { SessionPreviewReadout } from "@kenkaiiii/gg-protocol";
import { calculateActiveContextTokens } from "@kenkaiiii/gg-engine/internal/core/compaction/active-context.js";
import {
  savedReadout,
  sessionModelPrefs,
} from "@kenkaiiii/gg-engine/internal/core/session-model.js";
import { loadWorkspaceCustomCommands } from "@kenkaiiii/gg-engine/internal/core/custom-commands.js";
import {
  SessionManager,
  latestSessionLabel,
  messageTime,
  processIsAlive,
  type AppMarkerPayload,
} from "@kenkaiiii/gg-engine/internal/core/session-manager.js";
import { restoreDisplayHistory } from "@kenkaiiii/gg-engine/internal/core/session-transcript.js";
import type { HistorySource } from "./history-routes.js";

type PreviewSource = HistorySource & {
  savedIdentity?: {
    cwd: string;
    conversationId: string;
    entryId: (message: object) => string | undefined;
  };
  readout?: SessionPreviewReadout;
  getSessionLabel?: () => string | undefined;
};

/** The first bytes of a file, or "" when it can't be read. */
async function head(file: string, bytes: number): Promise<string> {
  const handle = await open(file, "r").catch(() => null);
  if (!handle) return "";
  try {
    const buffer = Buffer.alloc(bytes);
    const { bytesRead } = await handle.read(buffer, 0, bytes, 0);
    return buffer.subarray(0, bytesRead).toString("utf8");
  } finally {
    await handle.close();
  }
}

/**
 * A saved session's transcript, read without starting it, so a window can show
 * it the moment it's asked for while the session itself opens. Null for an
 * archived conversation: loading one thaws it, a write that belongs to a real open.
 */
export async function readHistorySource(
  sessionPath: string,
  cwd: string,
  sessionsDir: string,
  /** A session the daemon has open on that file (a window's, or one working in the background). */
  liveFor: (canonicalPath: string) => PreviewSource | undefined = () => undefined,
): Promise<PreviewSource | null> {
  const manager = new SessionManager(sessionsDir);
  // A conversation reopens at its newest checkpoint, whichever file was asked for.
  const canonical = (await manager.resolveCanonicalSession(sessionPath, cwd)) ?? sessionPath;
  const live = liveFor(canonical);
  if (live) return live;
  if (canonical.endsWith(".gz")) return null;
  const first = await head(canonical, 64);
  if (!first || first.startsWith('{"type":"gg_session_redirect"')) return null;
  const loaded = await manager.load(canonical, { canonical: true });
  const leaf = loaded.header.leafId;
  const messages = manager.getMessages(loaded.entries, leaf);
  const kenTurns = manager.getKenTurns(loaded.entries, leaf);
  const autopilot = manager.getAutopilotMarkers(loaded.entries, leaf);
  const appMarkers = [
    ...manager.getAppMarkers(loaded.entries, leaf),
    ...interruptedMarkers(manager, loaded.entries, messages),
  ];
  const prefs = sessionModelPrefs(loaded);
  let ids: WeakMap<object, string> | undefined;
  const source: PreviewSource = {
    savedIdentity: {
      cwd: loaded.header.cwd,
      conversationId: loaded.header.conversationId ?? loaded.header.id,
      entryId(message) {
        if (!ids) {
          ids = new WeakMap();
          for (const entry of loaded.entries) {
            if (entry.type === "message") ids.set(entry.message, entry.id);
          }
        }
        return ids.get(message);
      },
    },
    getSessionLabel: () => latestSessionLabel(loaded.entries),
    readout: prefs && savedReadout(prefs, calculateActiveContextTokens(messages)),
    getDisplayHistory: () => restoreDisplayHistory(manager, loaded.path, loaded.header, source),
    getMessages: () => messages,
    getKenTurns: () => kenTurns,
    getAutopilotMarkers: () => autopilot,
    getAppMarkers: () => appMarkers,
    getMessageTime: (message) => messageTime(message),
    loadCustomCommands: () => loadWorkspaceCustomCommands([cwd]),
  };
  return source;
}

/**
 * The "A run was interrupted" rows that opening this session will record (see
 * AgentSession.recordInterruptedRuns), so the preview already shows them
 * instead of the row popping in under the reader once the session opens.
 */
function interruptedMarkers(
  manager: SessionManager,
  entries: Parameters<SessionManager["getUnfinishedRuns"]>[0],
  messages: ReturnType<SessionManager["getMessages"]>,
): AppMarkerPayload[] {
  const at = messages.filter((m) => m.role !== "system").length;
  return manager
    .getUnfinishedRuns(entries)
    .filter((run) => run.pid === undefined || run.pid === process.pid || !processIsAlive(run.pid))
    .map((run) => ({
      version: 1,
      kind: "interrupted_run",
      afterMessageCount: at,
      recordedAfterMessageCount: at,
      data: { generation: run.generation, startedAt: run.startedAt },
    }));
}

/** Whether two session paths name the same file. */
export function samePath(a: string, b: string): boolean {
  return path.resolve(a) === path.resolve(b);
}
