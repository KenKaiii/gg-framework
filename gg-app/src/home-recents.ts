import type { PlayChannelState, SessionStatus } from "./agent";
import type { StartMode } from "./IconRail";
import { sessionKey } from "./session-marks";
import { matchesSession } from "./session-search";
import { sessionView } from "./sidebar-routing";
import type { ModeRow, SidebarProject, SidebarSession, SidebarView } from "./useWindowSessions";

type Recent = {
  key: string;
  at: number;
  title: string;
  status: SessionStatus;
} & ({ mode: "play"; channel: PlayChannelState } | { mode: SidebarView; row: ModeRow });

export function homeWork(
  projects: readonly SidebarProject[],
  modes: readonly ModeRow[],
  channels: readonly PlayChannelState[],
): Recent[] {
  const items = new Map<string, Recent>();
  for (const channel of channels) {
    const key = `play:${channel.id}`;
    items.set(key, {
      key,
      mode: "play",
      channel,
      title: channel.name,
      at: channel.lastActiveMs || Date.parse(channel.createdAt) || 0,
      status: channel.status === "asking" ? "ask" : channel.status === "working" ? "run" : "idle",
    });
  }
  const add = (row: ModeRow): void => {
    const { session, project } = row;
    if (session.archived || session.parked || session.mode === "play") return;
    if (!session.goal && !session.path) return;
    const key = session.goal ? `goal:${project.path}` : sessionKey(session.path!);
    const at = session.activeMs || session.createdMs || 0;
    const previous = items.get(key);
    // Keep the live target for a saved row that is open in another window.
    if (previous && previous.mode !== "play") {
      if (previous.row.session.windowLabel || (!session.windowLabel && previous.at >= at)) {
        previous.at = Math.max(previous.at, at);
        return;
      }
    }
    items.set(key, {
      key,
      at: Math.max(previous?.at ?? 0, at),
      mode: sessionView(session),
      title: session.title,
      status: session.status,
      row,
    });
  };
  for (const project of projects) for (const session of project.sessions) add({ session, project });
  for (const row of modes) add(row);
  return [...items.values()].sort((a, b) => b.at - a.at);
}

/** The order Home's sidebar lists the modes in: the rail's. */
const HOME_MODES: readonly (readonly [StartMode, string])[] = [
  ["play", "Play"],
  ["code", "Code"],
  ["chat", "Chat"],
  ["goal", "Goals"],
  ["motion", "Motion"],
];
/** Home's sections in their usual order, as list-order.ts keys them. */
export const HOME_MODE_KEYS: readonly string[] = HOME_MODES.map(([mode]) => mode);
/** How many of each mode's latest Home lists. */
const HOME_PER_MODE = 3;

/** One row in Home's sidebar: a session (or goal) to continue, or a Play channel. */
export interface HomeRow {
  readonly session: SidebarSession;
  readonly project: SidebarProject;
  readonly channel: PlayChannelState | null;
}
export interface HomeGroup {
  readonly mode: StartMode;
  readonly label: string;
  readonly rows: readonly HomeRow[];
}

/** Pure: "5m ago", as the sidecar words a session's last activity. */
export function agoLabel(at: number, now: number): string {
  if (!at) return "";
  const mins = Math.floor((now - at) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "yesterday" : `${days}d ago`;
}

/**
 * Pure: Home's sidebar, each mode's latest work in the rail's order. A mode
 * with nothing to continue is left out; a search lists every match.
 */
export function homeGroups(
  work: readonly Recent[],
  query: string,
  now: number,
  /** The Play channel this window shows, lit like an open session. */
  hereChannel: string | null = null,
): HomeGroup[] {
  const q = query.trim().toLowerCase();
  return HOME_MODES.flatMap(([mode, label]) => {
    const found = work.filter(
      (item) =>
        item.mode === mode &&
        (item.mode === "play"
          ? matchesSession(item, q)
          : matchesSession(item.row.session, q) || item.row.project.name.toLowerCase().includes(q)),
    );
    const rows = (q ? found : found.slice(0, HOME_PER_MODE)).map((item): HomeRow => {
      if (item.mode !== "play") return { ...item.row, channel: null };
      const { channel } = item;
      return {
        channel,
        project: { name: channel.name, path: channel.dir, sessions: [], busy: false },
        session: {
          key: item.key,
          title: `#${channel.name}`,
          path: null,
          status: item.status,
          windowLabel: null,
          here: channel.id === hereChannel,
          mode: "code",
          when: agoLabel(item.at, now),
        },
      };
    });
    return rows.length ? [{ mode, label, rows }] : [];
  });
}
