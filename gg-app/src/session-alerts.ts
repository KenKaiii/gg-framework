import { useEffect, useRef } from "react";
import type {
  BackgroundSession,
  BackgroundSessionEnd,
  NotificationTarget,
  SessionStatus,
  WindowSession,
} from "./agent";
import { alertEnabled, bannerTiming } from "./notifications";
import { playSound } from "./sounds";
import { sessionKey } from "./session-marks";
import { STATUS_WORD } from "./StatusGlyph";
import { needsYou } from "./session-status";
import { movedFile, sessionPresence, type SessionPresence } from "./session-unread";

/** "Finished" is only worth a banner after a run this long. */
export const FINISHED_AFTER_MS = 60_000;
/** Alerts wait this long, so autopilot's next round or a quick answer can cancel them. */
export const SETTLE_MS = 5_000;
/** Lines a grouped banner lists before "and N more". */
const GROUP_LINES = 3;
/** A run that ended with checks or a plan left open (the activity bar's "unverified"). */
export const UNVERIFIED_WORD = `${STATUS_WORD.ok}, needs a check`;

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
  /** A background chat: only news if its run failed. */
  onlyIfFailed?: true;
  target?: NotificationTarget;
}

type Outcome = BackgroundSessionEnd["outcome"];

// How background runs ended, by session; told by the sidecar as each leaves the list.
const endings = new Map<string, Outcome>();

/** Note a background list update: sessions working again forget their last ending. */
export function noteBackgroundSessions(
  sessions: readonly BackgroundSession[],
  ended: readonly BackgroundSessionEnd[],
  announce = false,
): void {
  for (const s of sessions) if (s.sessionPath) endings.delete(sessionKey(s.sessionPath));
  // An explicit end is authoritative; disappearing from the list can also mean reattachment.
  let cue: "error" | "done" | undefined;
  for (const e of ended) {
    const key = sessionKey(e.sessionPath);
    if (endings.get(key) === e.outcome) continue;
    endings.set(key, e.outcome);
    if (e.outcome === "failed" && alertEnabled("error")) cue = "error";
    else if (e.outcome === "completed") cue ??= "done";
  }
  while (endings.size > 512) endings.delete(endings.keys().next().value!);
  if (announce && cue) playSound(cue);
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
  allTurns: boolean,
): string | null {
  if (prev.status === next.status || !sameSession(prev, next)) return null;
  if (needsYou(next.status)) return STATUS_WORD[next.status];
  if (prev.status !== "run") return null;
  if (next.status === "bad" || next.status === "limited") return STATUS_WORD[next.status];
  if (allTurns && next.status === "ok") return STATUS_WORD.ok;
  // Away keeps the quieter default for chats and short runs.
  if (next.status === "ok" && next.mode !== "chat" && ranMs !== null && ranMs >= FINISHED_AFTER_MS)
    return STATUS_WORD.ok;
  return null;
}

/**
 * Pure: the news worth a notification between two snapshots: a session that
 * needs the user, stopped with an error, finished a long run (not a chat), or
 * finished in the background (how it ended is filled in by `settleAlert`). `runStarts` holds when each window's
 * current run began.
 */
export function sessionAlerts(
  prev: AlertSnapshot,
  next: AlertSnapshot,
  runStarts: ReadonlyMap<string, number>,
  now: number,
  allTurns = false,
): SessionAlert[] {
  const alerts: SessionAlert[] = [];
  for (const now_ of next.windows) {
    const was = prev.windows.find((w) => w.label === now_.label);
    if (!was) continue;
    const started = runStarts.get(now_.label);
    const body = windowAlert(was, now_, started === undefined ? null : now - started, allTurns);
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
    if (!after && movedFile(before, next.presence)) continue;
    const bg = prev.background.find((b) => b.sessionPath && sessionKey(b.sessionPath) === key);
    if (after) {
      // Still held in the background, now waiting on the user (a plan, a question).
      const held = next.background.find((b) => b.sessionPath && sessionKey(b.sessionPath) === key);
      const status = held?.status === "plan" ? "plan" : "ask";
      alerts.push({
        key,
        title: bg?.title ?? "GG Coder",
        body: STATUS_WORD[status],
        label: null,
        status,
      });
      continue;
    }
    // Questions and plans stay listed (above), so leaving the list means the run ended.
    alerts.push({
      key,
      title: bg?.title ?? "GG Coder",
      body: STATUS_WORD.ok,
      label: null,
      status: null,
      ...(!allTurns && bg?.mode === "chat" ? { onlyIfFailed: true as const } : {}),
    });
  }
  return alerts;
}

/** Pure: whether a waiting alert still holds (its window didn't move on, its session didn't come back). */
export function alertStillTrue(alert: SessionAlert, next: AlertSnapshot): boolean {
  if (alert.label === null) {
    const now = next.presence.get(alert.key);
    // Waiting in the background: still true while nobody has opened it or picked it back up.
    if (needsYou(alert.status)) return now !== undefined && now.owner === null && !now.working;
    return now === undefined;
  }
  const w = next.windows.find((x) => x.label === alert.label);
  return (
    w?.status === alert.status &&
    (!w.sessionPath || alert.key === w.label || sessionKey(w.sessionPath) === alert.key)
  );
}

/**
 * Pure: a waiting alert with what's known by delivery time: how a background
 * run ended (null: drop it, the user stopped it or a chat simply replied) and
 * whether a window's finished run left something unchecked.
 */
export function settleAlert(
  alert: SessionAlert,
  latest: AlertSnapshot,
  ending: Outcome | undefined,
): SessionAlert | null {
  if (alert.label !== null) {
    const w = latest.windows.find((x) => x.label === alert.label);
    return alert.status === "ok" && w?.unverified ? { ...alert, body: UNVERIFIED_WORD } : alert;
  }
  if (alert.status !== null) return alert;
  if (ending === "aborted") return null;
  if (ending === "failed") return { ...alert, body: STATUS_WORD.bad };
  if (alert.onlyIfFailed) return null;
  return ending === "unverified" ? { ...alert, body: UNVERIFIED_WORD } : alert;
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
    const before = prev.current;
    const alerts = sessionAlerts(before, next, runStarts.current, now, bannerTiming() !== "away");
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
    if (
      alerts.some(
        (a) =>
          needsYou(a.status) &&
          (!before.presence.has(a.key) || before.presence.get(a.key)?.working),
      )
    )
      playSound("input");
    for (const alert of alerts) {
      const source =
        alert.label === null
          ? before.background.find((b) => b.sessionPath && sessionKey(b.sessionPath) === alert.key)
          : windows.find((w) => w.label === alert.label);
      if (source) {
        const { sessionPath, cwd, mode } = source;
        alert.target = {
          label: alert.label,
          sessionPath,
          cwd,
          mode,
          ...("chatAgent" in source ? { chatAgent: source.chatAgent } : {}),
        };
      }
      pending.current.push(alert);
    }
    if (pending.current.length === 0 || timer.current !== null) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      const batch = pending.current.flatMap((a) => {
        if (!alertStillTrue(a, latest.current)) return [];
        const settled = settleAlert(a, latest.current, endings.get(a.key));
        return settled ? [settled] : [];
      });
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
