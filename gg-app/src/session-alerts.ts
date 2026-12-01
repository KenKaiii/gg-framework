import { useEffect, useRef } from "react";
import type { BackgroundSession, SessionStatus, WindowSession } from "./agent";
import { sessionKey } from "./session-marks";
import { sessionPresence, type SessionPresence } from "./session-unread";

/** "Finished" is only worth a banner after a run this long. */
export const FINISHED_AFTER_MS = 60_000;
/** Alerts wait this long, so autopilot's next round or a quick answer can cancel them. */
export const SETTLE_MS = 5_000;
/** Lines a grouped banner lists before "and N more". */
const GROUP_LINES = 3;

/** Everything one alert check needs from a moment in time. */
export interface AlertSnapshot {
  presence: SessionPresence;
  windows: readonly WindowSession[];
  background: readonly BackgroundSession[];
}

/** One OS notification's worth of news about one session. */
export interface SessionAlert {
  key: string;
  title: string;
  body: string;
  /** The window it's about (null: a background session) and the status that raised it. */
  label: string | null;
  status: SessionStatus | null;
}

export function alertSnapshot(
  windows: readonly WindowSession[],
  background: readonly BackgroundSession[],
): AlertSnapshot {
  return { presence: sessionPresence(windows, background), windows, background };
}

const EMPTY: AlertSnapshot = { presence: new Map(), windows: [], background: [] };

function sameSession(a: WindowSession, b: WindowSession): boolean {
  // A new session gets its file mid-run; only a switch between two files is a different one.
  if (!a.sessionPath || !b.sessionPath) return true;
  return sessionKey(a.sessionPath) === sessionKey(b.sessionPath);
}

function windowAlert(
  prev: WindowSession,
  next: WindowSession,
  ranMs: number | null,
): string | null {
  if (prev.status === next.status || !sameSession(prev, next)) return null;
  if (next.status === "ask") return "Needs you";
  if (prev.status !== "run") return null;
  if (next.status === "bad") return "Stopped with an error";
  // A chat is a conversation, and a short run was being watched anyway.
  if (next.status === "ok" && next.mode !== "chat" && ranMs !== null && ranMs >= FINISHED_AFTER_MS)
    return "Finished";
  return null;
}

/**
 * Pure: the news worth a notification between two snapshots: a session that
 * needs the user, stopped with an error, finished a long run (not a chat), or
 * stopped working in the background. `runStarts` holds when each window's
 * current run began.
 */
export function sessionAlerts(
  prev: AlertSnapshot,
  next: AlertSnapshot,
  runStarts: ReadonlyMap<string, number>,
  now: number,
): SessionAlert[] {
  const alerts: SessionAlert[] = [];
  for (const now_ of next.windows) {
    const was = prev.windows.find((w) => w.label === now_.label);
    if (!was) continue;
    const started = runStarts.get(now_.label);
    const body = windowAlert(was, now_, started === undefined ? null : now - started);
    if (!body) continue;
    alerts.push({
      key: now_.sessionPath ? sessionKey(now_.sessionPath) : now_.label,
      title: now_.title ?? "GG Coder",
      body,
      label: now_.label,
      status: now_.status,
    });
  }
  for (const [key, before] of prev.presence) {
    if (before.owner !== null || !before.working) continue;
    const after = next.presence.get(key);
    // Still working, or a window opened it: someone is (or will be) looking.
    if (after && (after.working || after.owner !== null)) continue;
    const bg = prev.background.find((b) => b.sessionPath && sessionKey(b.sessionPath) === key);
    if (after) {
      // Still held in the background, now waiting on the user (a plan, a question).
      alerts.push({
        key,
        title: bg?.title ?? "GG Coder",
        body: "Needs you",
        label: null,
        status: "ask",
      });
      continue;
    }
    if (bg?.mode === "chat") continue;
    // A background session may be holding a question, so don't claim it finished.
    alerts.push({
      key,
      title: bg?.title ?? "GG Coder",
      body: "Stopped working",
      label: null,
      status: null,
    });
  }
  return alerts;
}

/** Pure: whether a waiting alert still holds (its window didn't move on, its session didn't come back). */
export function alertStillTrue(alert: SessionAlert, next: AlertSnapshot): boolean {
  if (alert.label === null) {
    const now = next.presence.get(alert.key);
    // Waiting in the background: still true while nobody has opened it or picked it back up.
    if (alert.status === "ask") return now !== undefined && now.owner === null && !now.working;
    return now === undefined;
  }
  const w = next.windows.find((x) => x.label === alert.label);
  return w?.status === alert.status;
}

/** Pure: one banner for a batch; several sessions share it, newest news per session. */
export function groupAlerts(
  alerts: readonly SessionAlert[],
): { title: string; body: string } | null {
  const latest = new Map<string, SessionAlert>();
  for (const a of alerts) {
    latest.delete(a.key);
    latest.set(a.key, a);
  }
  const list = [...latest.values()];
  if (list.length === 0) return null;
  if (list.length === 1) return { title: list[0]!.title, body: list[0]!.body };
  const lines = list.slice(0, GROUP_LINES).map((a) => `${a.title}: ${a.body}`);
  if (list.length > GROUP_LINES) lines.push(`and ${list.length - GROUP_LINES} more`);
  return { title: `${list.length} sessions`, body: lines.join("\n") };
}

/** Pure: the window that announces for all of them (`main` first). */
export function isAlertLeader(windows: readonly WindowSession[], self: string): boolean {
  return windows[0]?.label === self;
}

/**
 * Raises OS notifications from the leader window, for every window and
 * background session. News settles for SETTLE_MS first, then goes to `deliver`
 * as one batch; `deliver` decides whether anyone is looking.
 */
export function useSessionAlerts(
  windows: readonly WindowSession[],
  background: readonly BackgroundSession[],
  self: string,
  deliver: (alerts: SessionAlert[]) => void,
): void {
  const prev = useRef<AlertSnapshot>(EMPTY);
  const runStarts = useRef(new Map<string, number>());
  const pending = useRef<SessionAlert[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef<AlertSnapshot>(EMPTY);

  useEffect(() => {
    const next = alertSnapshot(windows, background);
    const now = Date.now();
    const alerts = sessionAlerts(prev.current, next, runStarts.current, now);
    for (const w of windows) {
      if (w.status !== "run") runStarts.current.delete(w.label);
      else if (!runStarts.current.has(w.label)) runStarts.current.set(w.label, now);
    }
    prev.current = next;
    latest.current = next;
    pending.current = pending.current.filter((a) => alertStillTrue(a, next));
    if (!isAlertLeader(windows, self)) {
      pending.current = [];
      return;
    }
    pending.current.push(...alerts);
    if (pending.current.length === 0 || timer.current !== null) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      const batch = pending.current.filter((a) => alertStillTrue(a, latest.current));
      pending.current = [];
      if (batch.length > 0) deliver(batch);
    }, SETTLE_MS);
  }, [windows, background, self, deliver]);

  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );
}
