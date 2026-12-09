// Which live session a window or phone opening a conversation should share, so
// one conversation never runs in two sessions (two captains on one file).
import type { ChatAgentId } from "../chat-agents/index.js";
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
  /** Take back one working in the background (detached-sessions.ts). */
  reattach: (
    sessionPath: string,
    mode: WorkspaceMode,
    chatAgent: ChatAgentId,
    cwd: string,
  ) => Promise<string | null>;
  /** One a phone holds, or a window too when `windows` (holds.ts). */
  findHeld: (
    sessionPath: string,
    mode: WorkspaceMode,
    chatAgent: ChatAgentId,
    opts: { windows: boolean },
  ) => string | null;
}) {
  return async (
    mode: WorkspaceMode,
    chatAgent: ChatAgentId,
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
    const back = await deps.reattach(lookup, mode, chatAgent, cwd);
    if (back) return back;
    const held = deps.findHeld(lookup, mode, chatAgent, { windows: client === "phone" });
    if (held) return held;
    if (mode !== "code") return null;
    for (const s of deps.sessions()) {
      if (!deps.headless.has(s.id)) continue;
      const own = s.sessionPath();
      if (own !== undefined && samePath(own, lookup)) return s.id;
    }
    return null;
  };
}
