// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import type { BackgroundSession, WindowSession } from "./agent";
import { playSound } from "./sounds";
import { setAlertPreference } from "./notifications";
vi.mock("./sounds", () => ({ playSound: vi.fn() }));
import {
  FINISHED_AFTER_MS,
  SETTLE_MS,
  alertSnapshot,
  groupAlerts,
  isAlertLeader,
  alertStillTrue,
  noteBackgroundSessions,
  settleAlert,
  UNVERIFIED_WORD,
  sessionAlerts,
  useSessionAlerts,
  type SessionAlert,
} from "./session-alerts";

const win = (
  label: string,
  status: WindowSession["status"],
  over: Partial<WindowSession> = {},
): WindowSession => ({
  label,
  mode: "code",
  cwd: "/p",
  sessionPath: `/s/${label}.jsonl`,
  title: "Fix login",
  status,
  ...over,
});
const bg = (sessionPath: string, mode: BackgroundSession["mode"] = "code"): BackgroundSession => ({
  sessionId: sessionPath,
  sessionPath,
  cwd: "/p",
  mode,
  chatAgent: "general",
  title: "Refactor auth",
});
const snap = (windows: WindowSession[], background: BackgroundSession[] = []) =>
  alertSnapshot(windows, background);
const longRun = new Map([["main", 0]]);
const bodies = (alerts: SessionAlert[]) => alerts.map((a) => a.body);

describe("sessionAlerts", () => {
  const run = snap([win("main", "run")]);

  it("reports errors and questions at once, and finishes only after a long run", () => {
    const at = FINISHED_AFTER_MS;
    expect(bodies(sessionAlerts(run, snap([win("main", "bad")]), longRun, 1))).toEqual(["Failed"]);
    expect(bodies(sessionAlerts(run, snap([win("main", "ask")]), longRun, 1))).toEqual([
      "Needs you",
    ]);
    expect(sessionAlerts(run, snap([win("main", "ok")]), longRun, at - 1)).toEqual([]);
    expect(sessionAlerts(run, snap([win("main", "ok")]), longRun, at)).toEqual([
      {
        key: "/s/main.jsonl",
        title: "Fix login",
        body: "Done",
        label: "main",
        status: "ok",
      },
    ]);
  });

  it("never says a chat finished, but still says when one needs you", () => {
    const chat = snap([win("main", "run", { mode: "chat" })]);
    const at = FINISHED_AFTER_MS * 2;
    expect(sessionAlerts(chat, snap([win("main", "ok", { mode: "chat" })]), longRun, at)).toEqual(
      [],
    );
    expect(
      bodies(sessionAlerts(chat, snap([win("main", "ask", { mode: "chat" })]), longRun, at)),
    ).toEqual(["Needs you"]);
  });

  it("speaks for every window, not just its own", () => {
    const prev = snap([win("main", "ok"), win("project-2", "run")]);
    const next = snap([win("main", "ok"), win("project-2", "ask")]);
    expect(sessionAlerts(prev, next, new Map(), 1)[0]?.label).toBe("project-2");
  });

  it("doesn't treat switching to another session as finishing", () => {
    const prev = snap([win("main", "run", { sessionPath: "/s/a.jsonl" })]);
    const next = snap([win("main", "ok", { sessionPath: "/s/b.jsonl" })], [bg("/s/a.jsonl")]);
    expect(sessionAlerts(prev, next, longRun, FINISHED_AFTER_MS)).toEqual([]);
  });

  it("announces a background session that finished; a chat only if it failed", () => {
    const prev = snap([win("main", "ok")], [bg("/s/x.jsonl"), bg("/s/c.jsonl", "chat")]);
    const next = snap([win("main", "ok")]);
    const alerts = sessionAlerts(prev, next, new Map(), 1);
    expect(alerts[0]).toEqual({
      key: "/s/x.jsonl",
      title: "Refactor auth",
      body: "Done",
      label: null,
      status: null,
    });
    const chat = alerts[1]!;
    expect(settleAlert(chat, next, "completed")).toBeNull();
    expect(settleAlert(chat, next, undefined)).toBeNull();
    expect(settleAlert(chat, next, "failed")?.body).toBe("Failed");
  });

  it("announces a background session that stops to wait on the user, while nobody opens it", () => {
    const prev = snap([win("main", "ok")], [bg("/s/x.jsonl")]);
    const next = snap([win("main", "ok")], [{ ...bg("/s/x.jsonl"), status: "ask" }]);
    const alerts = sessionAlerts(prev, next, new Map(), 1);
    expect(alerts).toMatchObject([{ key: "/s/x.jsonl", body: "Needs you", label: null }]);
    expect(alertStillTrue(alerts[0]!, next)).toBe(true);
    expect(
      alertStillTrue(alerts[0]!, snap([win("main", "ask", { sessionPath: "/s/x.jsonl" })])),
    ).toBe(false);
  });

  it("says Plan ready for a plan to review, and Hit a limit when a run stops on one", () => {
    expect(bodies(sessionAlerts(run, snap([win("main", "plan")]), longRun, 1))).toEqual([
      "Plan ready",
    ]);
    expect(bodies(sessionAlerts(run, snap([win("main", "limited")]), longRun, 1))).toEqual([
      "Hit a limit",
    ]);
    const prev = snap([win("main", "ok")], [bg("/s/x.jsonl")]);
    const next = snap([win("main", "ok")], [{ ...bg("/s/x.jsonl"), status: "plan" }]);
    const alerts = sessionAlerts(prev, next, new Map(), 1);
    expect(alerts).toMatchObject([{ key: "/s/x.jsonl", body: "Plan ready", status: "plan" }]);
    expect(alertStillTrue(alerts[0]!, next)).toBe(true);
  });

  it("stays quiet when a background session's compaction moves it to a new file", () => {
    const live = (sessionPath: string) => ({ ...bg(sessionPath), sessionId: "live-1" });
    const prev = snap([win("main", "ok")], [live("/s/x.jsonl")]);
    const next = snap([win("main", "ok")], [live("/s/x2.jsonl")]);
    expect(sessionAlerts(prev, next, new Map(), 1)).toEqual([]);
  });

  it("stays quiet when a window opens a background session", () => {
    const prev = snap([win("main", "ok")], [bg("/s/x.jsonl")]);
    const next = snap([win("main", "idle", { sessionPath: "/s/x.jsonl" })]);
    expect(sessionAlerts(prev, next, new Map(), 1)).toEqual([]);
  });
});

describe("groupAlerts", () => {
  const alert = (key: string, title: string, body: string): SessionAlert => ({
    key,
    title,
    body,
    label: "main",
    status: "ok",
  });

  it("shows one session's news as its own banner", () => {
    expect(groupAlerts([alert("a", "Fix login", "Done")])).toEqual({
      title: "Fix login",
      body: "Done",
    });
    expect(groupAlerts([])).toBeNull();
  });

  it("puts several sessions in one banner, latest news per session", () => {
    expect(
      groupAlerts([
        alert("a", "Fix login", "Needs you"),
        alert("b", "Refactor", "Done"),
        alert("a", "Fix login", "Done"),
        alert("c", "Docs", "Failed"),
        alert("d", "Tests", "Done"),
      ]),
    ).toEqual({
      title: "4 sessions",
      body: "Refactor: Done\nFix login: Done\nDocs: Failed\nand 1 more",
    });
  });
});

describe("useSessionAlerts", () => {
  afterEach(() => vi.useRealTimers());

  function mount(self = "main") {
    vi.useFakeTimers();
    const deliver = vi.fn<(alerts: SessionAlert[]) => void>();
    const hook = renderHook(
      ({ ws, b }: { ws: WindowSession[]; b: BackgroundSession[] }) =>
        useSessionAlerts(ws, b, self, deliver),
      {
        initialProps: {
          ws: [win("main", "idle"), win("project-2", "idle")],
          b: [] as BackgroundSession[],
        },
      },
    );
    const set = (ws: WindowSession[], b: BackgroundSession[] = []) => hook.rerender({ ws, b });
    return { deliver, set };
  }

  it("waits for news to settle, then delivers it in one batch", () => {
    const { deliver, set } = mount();
    set([win("main", "run"), win("project-2", "run")]);
    vi.advanceTimersByTime(FINISHED_AFTER_MS);
    set([win("main", "bad"), win("project-2", "run")]);
    set([win("main", "bad"), win("project-2", "ask")]);
    vi.advanceTimersByTime(SETTLE_MS - 1);
    expect(deliver).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(deliver).toHaveBeenCalledTimes(1);
    expect(bodies(deliver.mock.calls[0]![0])).toEqual(["Failed", "Needs you"]);
  });

  it("drops news that stopped being true before it settled (autopilot's next round)", () => {
    const { deliver, set } = mount();
    set([win("main", "run"), win("project-2", "idle")]);
    vi.advanceTimersByTime(FINISHED_AFTER_MS);
    set([win("main", "ok"), win("project-2", "idle")]);
    set([win("main", "run"), win("project-2", "idle")]);
    vi.advanceTimersByTime(SETTLE_MS);
    expect(deliver).not.toHaveBeenCalled();
  });

  it("chimes once for a background question and keeps its click target while it settles", () => {
    vi.mocked(playSound).mockClear();
    const { deliver, set } = mount();
    const ws = [win("main", "idle")];
    const task = bg("/s/background.jsonl");
    set(ws, [task]);
    set(ws, [{ ...task, status: "ask" }]);
    set(ws, [{ ...task, status: "ask" }]);
    expect(playSound).toHaveBeenCalledExactlyOnceWith("input");
    vi.advanceTimersByTime(SETTLE_MS);
    expect(deliver.mock.calls[0]?.[0][0]?.target).toEqual({
      sessionPath: task.sessionPath,
      cwd: task.cwd,
      mode: task.mode,
      label: null,
      chatAgent: task.chatAgent,
    });
  });

  it("includes short runs with Always, but never targets a replacement in the same window", () => {
    setAlertPreference("timing", "always");
    try {
      const { deliver, set } = mount();
      set([win("main", "run")]);
      set([win("main", "ok")]);
      vi.advanceTimersByTime(SETTLE_MS);
      expect(deliver.mock.calls[0]?.[0][0]?.target?.sessionPath).toBe("/s/main.jsonl");
      set([win("main", "run")]);
      set([win("main", "ok")]);
      set([win("main", "ok", { sessionPath: "/other.jsonl" })]);
      vi.advanceTimersByTime(SETTLE_MS);
      expect(deliver).toHaveBeenCalledTimes(1);
    } finally {
      setAlertPreference("timing", "away");
    }
  });

  it("only the leader window delivers", () => {
    vi.mocked(playSound).mockClear();
    const { deliver, set } = mount("project-2");
    set([win("main", "run"), win("project-2", "run")]);
    set([win("main", "ask"), win("project-2", "ask")]);
    expect(playSound).not.toHaveBeenCalled();
    vi.advanceTimersByTime(SETTLE_MS);
    expect(deliver).not.toHaveBeenCalled();
  });
});

describe("isAlertLeader", () => {
  it("picks the first listed window (main)", () => {
    const list = [win("main", "ok"), win("project-2", "ok")];
    expect(isAlertLeader(list, "main")).toBe(true);
    expect(isAlertLeader(list, "project-2")).toBe(false);
  });
});

// Regression: a background run that finished said "Stopped working", and one that failed said the same.
describe("settleAlert", () => {
  const prev = snap([win("main", "ok")], [bg("/s/x.jsonl")]);
  const gone = snap([win("main", "ok")]);
  const [finished] = sessionAlerts(prev, gone, new Map(), 1);

  it("says how a background run ended, and drops one the user stopped", () => {
    expect(settleAlert(finished!, gone, "completed")?.body).toBe("Done");
    expect(settleAlert(finished!, gone, undefined)?.body).toBe("Done");
    expect(settleAlert(finished!, gone, "failed")?.body).toBe("Failed");
    expect(settleAlert(finished!, gone, "unverified")?.body).toBe(UNVERIFIED_WORD);
    expect(settleAlert(finished!, gone, "aborted")).toBeNull();
  });

  it("says a window's finished run left something unchecked", () => {
    const run = snap([win("main", "run")]);
    const done = snap([win("main", "ok", { unverified: true })]);
    const [alert] = sessionAlerts(run, done, longRun, FINISHED_AFTER_MS);
    expect(settleAlert(alert!, done, undefined)?.body).toBe(UNVERIFIED_WORD);
    expect(settleAlert(alert!, snap([win("main", "ok")]), undefined)?.body).toBe("Done");
  });

  it("delivers a failed background run as failed", () => {
    vi.useFakeTimers();
    try {
      const deliver = vi.fn<(alerts: SessionAlert[]) => void>();
      const hook = renderHook(
        ({ windows, background }) => useSessionAlerts(windows, background, "main", deliver),
        { initialProps: { windows: [win("main", "ok")], background: [bg("/s/x.jsonl")] } },
      );
      noteBackgroundSessions([], [{ sessionPath: "/s/x.jsonl", outcome: "failed" }]);
      hook.rerender({ windows: [win("main", "ok")], background: [] });
      vi.advanceTimersByTime(SETTLE_MS);
      expect(bodies(deliver.mock.calls[0]![0])).toEqual(["Failed"]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("background sounds", () => {
  it("uses explicit outcomes, not disappearing rows, even with notifications off", () => {
    vi.mocked(playSound).mockClear();
    setAlertPreference("notifications", false);
    const task = bg("/s/detached.jsonl");
    const sessionPath = task.sessionPath!;
    try {
      noteBackgroundSessions([task], [], true);
      noteBackgroundSessions([], [], true);
      for (const outcome of ["aborted", "unverified"] as const) {
        noteBackgroundSessions([], [{ sessionPath, outcome }], true);
      }
      expect(playSound).not.toHaveBeenCalled();
      noteBackgroundSessions([], [{ sessionPath, outcome: "completed" }], true);
      noteBackgroundSessions([], [{ sessionPath, outcome: "completed" }], true);
      expect(playSound).toHaveBeenCalledExactlyOnceWith("done");
      noteBackgroundSessions([task], [], true);
      noteBackgroundSessions([], [{ sessionPath, outcome: "failed" }], true);
      expect(vi.mocked(playSound).mock.calls).toEqual([["done"], ["error"]]);
    } finally {
      setAlertPreference("notifications", true);
    }
  });
});
