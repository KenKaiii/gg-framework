// Which live session a window or phone opening a conversation should share, so
// one conversation never runs in two sessions (two captains on one file).
import { samePath } from "./history-preview.js";
import type { WorkspaceMode } from "./session-types.js";

export interface LookupSession {
  id: string;
  mode: WorkspaceMode;
  playChannelId?: string | null;
  playProject?: string | null;
  sessionPath: () => string | undefined;
}

export type OpeningClient = "window" | "phone";

export function createLiveSessionLookup(deps: {
  sessions: () => Iterable<LookupSession>;
  /** Play sessions the daemon opened with no window, not yet in the background. */
  headless: ReadonlySet<string>;
  channelIdOfDir: (cwd: string) => string | null;
  newestCheckpoint: (sessionPath: string, cwd: string) => Promise<string | null>;
  /** Take back one working in the background (detached-sessions.ts). */
  reattach: (sessionPath: string, mode: WorkspaceMode) => string | null;
  /** One a phone holds, or a window too when `windows` (holds.ts). */
  findHeld: (sessionPath: string, mode: WorkspaceMode, opts: { windows: boolean }) => string | null;
}) {
  return async (
    mode: WorkspaceMode,
    cwd: string,
    sessionPath: string | undefined,
    client: OpeningClient,
  ): Promise<string | null> => {
    // A channel's folder with no conversation named: its live captain, as ensureChannel finds it.
    const channelId = !sessionPath && mode === "code" ? deps.channelIdOfDir(cwd) : null;
    const captain = channelId
      ? [...deps.sessions()].find((s) => s.playChannelId === channelId && !s.playProject)
      : undefined;
    if (captain && deps.headless.has(captain.id)) return captain.id;
    const lookup = sessionPath ?? captain?.sessionPath();
    if (!lookup) return null;
    // A chat can change agents while in the background. Its file still identifies it.
    const find = (file: string): string | null => {
      const live =
        deps.reattach(file, mode) ?? deps.findHeld(file, mode, { windows: client === "phone" });
      if (live || mode !== "code") return live;
      for (const s of deps.sessions()) {
        if (!deps.headless.has(s.id)) continue;
        const own = s.sessionPath();
        if (own !== undefined && samePath(own, file)) return s.id;
      }
      return null;
    };
    const direct = find(lookup);
    if (direct) return direct;
    // Compaction can move a live conversation to a new file while a client is away.
    const newest = await deps.newestCheckpoint(lookup, cwd).catch(() => null);
    return newest && !samePath(newest, lookup) ? find(newest) : null;
  };
}
