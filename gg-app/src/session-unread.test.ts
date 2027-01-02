// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import type { BackgroundSession, WindowSession } from "./agent";
import {
  finishedChannels,
  clearUnlisted,
  finishedSessions,
  markRead,
  markUnread,
  railUnread,
  sessionPresence,
  usePlayUnreadTracking,
  useUnreadSessions,
  useUnreadSnapshot,
  useUnreadTracking,
  useUnreadViews,
} from "./session-unread";
import { continueSession } from "./session-continuations";
import type { SidebarSession } from "./useWindowSessions";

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

  it("doesn't count a background compaction's new file as finishing", () => {
    const live = (sessionPath: string) => ({ ...bg(sessionPath), sessionId: "live-1" });
    const out = step([[], [live("/s/a.jsonl")]], [[], [live("/s/a2.jsonl")]], true);
    expect(out).toEqual({ read: [], unread: [] });
  });

  // Regression: the mark stayed on the file from before the compaction, so the rail's dot never went.
  it("follows a chat to its new file, so opening it clears the mark", async () => {
    const { renderHook, act } = await import("@testing-library/react");
    const chat = (sessionPath: string): BackgroundSession => ({ ...bg(sessionPath), mode: "chat" });
    const other = win("main", "/s/other.jsonl", "idle");
    const views = renderHook(() => useUnreadViews());
    const tracker = renderHook(
      ({ ws, held }: { ws: WindowSession[]; held: BackgroundSession[] }) =>
        useUnreadTracking(ws, held, "main"),
      { initialProps: { ws: [other], held: [chat("/s/m1.jsonl")] } },
    );
    act(() => continueSession("/s/m1.jsonl", "/s/m2.jsonl"));
    act(() => tracker.rerender({ ws: [other], held: [chat("/s/m2.jsonl")] }));
    expect(views.result.current.size).toBe(0);
    act(() => tracker.rerender({ ws: [other], held: [] }));
    expect([...views.result.current]).toEqual(["chat"]);
    // It compacts again before it's opened: the mark moves along.
    act(() => continueSession("/s/m2.jsonl", "/s/m3.jsonl"));
    expect(JSON.parse(localStorage.getItem("gg-sidebar-unread") ?? "[]")).toEqual(["/s/m3.jsonl"]);
    act(() => markRead("/s/m3.jsonl"));
    expect(views.result.current.size).toBe(0);
  });

  it("clears marks no listed session can clear, but not ones made since the list was read", async () => {
    const { renderHook, act } = await import("@testing-library/react");
    const { result } = renderHook(() => useUnreadSnapshot());
    act(() => markUnread("/s/gone.jsonl", "chat"));
    act(() => markUnread("/s/here.jsonl", "chat"));
    act(() => markUnread("/s/video.jsonl", "motion"));
    const before = result.current.keys;
    act(() => markUnread("/s/new.jsonl", "chat"));
    // An empty list says nothing about what exists.
    act(() => clearUnlisted("chat", [], before));
    expect(result.current.keys.size).toBe(4);
    act(() => clearUnlisted("chat", ["/s/here.jsonl.gz"], before));
    expect([...result.current.keys]).toEqual(["/s/here.jsonl", "/s/video.jsonl", "/s/new.jsonl"]);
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

  it("lets go of the oldest marks past the newest hundred", () => {
    const old = Array.from({ length: 292 }, (_, i) => `/s/old${i}.jsonl`);
    localStorage.setItem("gg-sidebar-unread", JSON.stringify(old));
    localStorage.setItem("gg-sidebar-unread-views", JSON.stringify({ [old[0]!]: "code" }));
    markUnread("/s/new.jsonl", "chat");
    const kept = JSON.parse(localStorage.getItem("gg-sidebar-unread") ?? "[]") as string[];
    expect(kept).toEqual([...old.slice(-100), "/s/new.jsonl"]);
    expect(JSON.parse(localStorage.getItem("gg-sidebar-unread-views") ?? "{}")).toEqual({
      "/s/new.jsonl": "chat",
    });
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

const row = (path: string, status: SidebarSession["status"] = "ok"): SidebarSession =>
  ({ key: path, path, status }) as SidebarSession;

describe("the rail's dots", () => {
  it("dots Code only for an unread session its list holds, so an unlisted one can't keep it on", async () => {
    const { renderHook, act } = await import("@testing-library/react");
    const { result } = renderHook(() => useUnreadSnapshot());
    act(() => markUnread("/s/old.jsonl", "code"));
    act(() => markUnread("/s/chat.jsonl", "chat"));
    expect([...railUnread(result.current, [row("/s/new.jsonl")])]).toEqual(["chat"]);
    expect(railUnread(result.current, [row("/s/old.jsonl")]).has("code")).toBe(true);
    // A stopped run isn't bright in the list, so it doesn't dot the rail either.
    expect(railUnread(result.current, [row("/s/old.jsonl", "stop")]).has("code")).toBe(false);
  });

  it("finds a Play channel that finished unwatched", () => {
    const prev = new Map([
      ["a", "working"],
      ["b", "working"],
      ["c", "idle"],
    ] as const);
    const next = new Map([
      ["a", "idle"],
      ["b", "idle"],
      ["c", "idle"],
    ] as const);
    expect(finishedChannels(prev, next, "b")).toEqual(["a"]);
  });

  it("dots Play when a channel finishes unwatched, until it's shown", async () => {
    const { renderHook, act } = await import("@testing-library/react");
    const channel = (status: "idle" | "working") => [{ id: "c1", status }] as never;
    const views = renderHook(() => useUnreadViews());
    const tracker = renderHook(
      ({ channels, watching }: { channels: never; watching: string | null }) =>
        usePlayUnreadTracking(channels, watching),
      { initialProps: { channels: channel("working"), watching: null as string | null } },
    );
    act(() => tracker.rerender({ channels: channel("idle"), watching: null }));
    expect([...views.result.current]).toEqual(["play"]);
    act(() => tracker.rerender({ channels: channel("idle"), watching: "c1" }));
    expect(views.result.current.size).toBe(0);
  });
});
