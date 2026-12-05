// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import type { BackgroundSession, WindowSession } from "./agent";
import {
  finishedSessions,
  markRead,
  markUnread,
  sessionPresence,
  useUnreadSessions,
  useUnreadViews,
} from "./session-unread";

afterEach(() => localStorage.clear());

const win = (
  label: string,
  sessionPath: string,
  status: WindowSession["status"],
): WindowSession => ({
  label,
  mode: "code",
  cwd: "/p",
  sessionPath,
  title: null,
  status,
});
const bg = (sessionPath: string): BackgroundSession => ({
  sessionId: sessionPath,
  sessionPath,
  cwd: "/p",
  mode: "code",
  chatAgent: "general",
  title: null,
});
const step = (
  before: [WindowSession[], BackgroundSession[]],
  after: [WindowSession[], BackgroundSession[]],
  focused: boolean,
) => finishedSessions(sessionPresence(...before), sessionPresence(...after), "main", focused);

describe("unread sessions", () => {
  it("marks this window's session read when it finishes while the window has focus", () => {
    const out = step(
      [[win("main", "/s/a.jsonl", "run")], []],
      [[win("main", "/s/a.jsonl", "ok")], []],
      true,
    );
    expect(out).toEqual({ read: ["/s/a.jsonl"], unread: [] });
  });

  it("marks it unread when it finishes while the window is in the background", () => {
    const out = step(
      [[win("main", "/s/a.jsonl", "run")], []],
      [[win("main", "/s/a.jsonl", "ok")], []],
      false,
    );
    expect(out).toEqual({ read: [], unread: ["/s/a.jsonl"] });
  });

  it("marks a session that finished in the background unread, even while this window has focus", () => {
    const out = step(
      [[win("main", "/s/b.jsonl", "idle")], [bg("/s/a.jsonl")]],
      [[win("main", "/s/b.jsonl", "idle")], []],
      true,
    );
    expect(out).toEqual({ read: [], unread: ["/s/a.jsonl"] });
  });

  it("leaves another window's sessions to that window", () => {
    const out = step(
      [[win("other", "/s/a.jsonl", "run")], []],
      [[win("other", "/s/a.jsonl", "ok")], []],
      false,
    );
    expect(out).toEqual({ read: [], unread: [] });
  });

  it("doesn't count switching away mid-run as finishing", () => {
    const out = step(
      [[win("main", "/s/a.jsonl", "run")], []],
      [[win("main", "/s/b.jsonl", "idle")], [bg("/s/a.jsonl")]],
      true,
    );
    expect(out).toEqual({ read: [], unread: [] });
  });

  it("keeps the marks on this computer, one per session whatever its storage", async () => {
    const { renderHook, act } = await import("@testing-library/react");
    const { result } = renderHook(() => useUnreadSessions());
    act(() => markUnread("/s/a.jsonl.gz"));
    expect(result.current.has("/s/a.jsonl")).toBe(true);
    expect(JSON.parse(localStorage.getItem("gg-sidebar-unread") ?? "[]")).toEqual(["/s/a.jsonl"]);
    act(() => markRead("/s/a.jsonl"));
    expect(result.current.has("/s/a.jsonl")).toBe(false);
  });

  it("remembers which mode's list each unread session is in, for the rail", async () => {
    const { renderHook, act } = await import("@testing-library/react");
    const { result } = renderHook(() => useUnreadViews());
    act(() => markUnread("/s/chat.jsonl", "chat"));
    act(() => markUnread("/s/old.jsonl"));
    expect([...result.current]).toEqual(["chat"]);
    act(() => markRead("/s/chat.jsonl"));
    expect(result.current.size).toBe(0);
  });

  it("files a session by its mode, and keeps a goal a goal once the background has it", () => {
    const goalWin: WindowSession = { ...win("main", "/s/g.jsonl", "run"), mode: "goal" };
    const chatBg: BackgroundSession = { ...bg("/s/c.jsonl"), mode: "chat" };
    const before = sessionPresence([goalWin], [chatBg]);
    expect(before.get("/s/g.jsonl")?.view).toBe("goal");
    expect(before.get("/s/c.jsonl")?.view).toBe("chat");
    const after = sessionPresence([win("main", "/s/b.jsonl", "idle")], [bg("/s/g.jsonl")], before);
    expect(after.get("/s/g.jsonl")?.view).toBe("goal");
  });
});
