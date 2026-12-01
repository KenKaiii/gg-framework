// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import type { BackgroundSession, WindowSession } from "./agent";
import {
  FINISHED_AFTER_MS,
  SETTLE_MS,
  alertSnapshot,
  groupAlerts,
  isAlertLeader,
  alertStillTrue,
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
    expect(bodies(sessionAlerts(run, snap([win("main", "bad")]), longRun, 1))).toEqual([
      "Stopped with an error",
    ]);
    expect(bodies(sessionAlerts(run, snap([win("main", "ask")]), longRun, 1))).toEqual([
      "Needs you",
    ]);
    expect(sessionAlerts(run, snap([win("main", "ok")]), longRun, at - 1)).toEqual([]);
    expect(sessionAlerts(run, snap([win("main", "ok")]), longRun, at)).toEqual([
      {
        key: "/s/main.jsonl",
        title: "Fix login",
        body: "Finished",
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

  it("announces a background session that stopped, except chats", () => {
    const prev = snap([win("main", "ok")], [bg("/s/x.jsonl"), bg("/s/c.jsonl", "chat")]);
    const next = snap([win("main", "ok")]);
    expect(sessionAlerts(prev, next, new Map(), 1)).toEqual([
      {
        key: "/s/x.jsonl",
        title: "Refactor auth",
        body: "Stopped working",
        label: null,
        status: null,
      },
    ]);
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
    expect(groupAlerts([alert("a", "Fix login", "Finished")])).toEqual({
      title: "Fix login",
      body: "Finished",
    });
    expect(groupAlerts([])).toBeNull();
  });

  it("puts several sessions in one banner, latest news per session", () => {
    expect(
      groupAlerts([
        alert("a", "Fix login", "Needs you"),
        alert("b", "Refactor", "Finished"),
        alert("a", "Fix login", "Finished"),
        alert("c", "Docs", "Stopped with an error"),
        alert("d", "Tests", "Finished"),
      ]),
    ).toEqual({
      title: "4 sessions",
      body: "Refactor: Finished\nFix login: Finished\nDocs: Stopped with an error\nand 1 more",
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
    expect(bodies(deliver.mock.calls[0]![0])).toEqual(["Stopped with an error", "Needs you"]);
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

  it("only the leader window delivers", () => {
    const { deliver, set } = mount("project-2");
    set([win("main", "run"), win("project-2", "run")]);
    set([win("main", "ask"), win("project-2", "ask")]);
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
