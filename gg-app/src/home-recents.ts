import type { PlayChannelState, SessionStatus } from "./agent";
import { needsYou } from "./session-status";
import { sessionKey } from "./session-marks";
import { sessionView } from "./sidebar-routing";
import type { ModeRow, SidebarProject, SidebarView } from "./useWindowSessions";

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

export function homeActivity(work: readonly Recent[], now: number) {
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  return {
    "Active today": work.filter((item) => item.at >= midnight && item.at <= now),
    Working: work.filter((item) => item.status === "run"),
    "Needs you": work.filter((item) => needsYou(item.status) || item.status === "limited"),
  };
}
