// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/plugin-log", () => ({ error: vi.fn(), info: vi.fn() }));
vi.mock("@tauri-apps/api/webviewWindow", () => ({
  getCurrentWebviewWindow: () => ({
    label: "main",
    listen: vi.fn(() => Promise.resolve(() => {})),
  }),
}));

import type { DiscoveredProject, RecentSession, WindowSession } from "./agent";
import {
  SIDEBAR_SESSIONS,
  mergeGoals,
  mergeModeSessions,
  mergeSidebar,
  reopened,
} from "./useWindowSessions";

const project = (name: string): DiscoveredProject => ({
  name,
  path: `/Users/me/${name}`,
  lastActiveMs: 0,
  lastActiveDisplay: "1h",
  sources: ["ggcoder"],
});
const session = (dir: string, id: string, preview = `Session ${id}`): RecentSession => ({
  id,
  path: `/Users/me/.gg/sessions/${dir}/${id}.jsonl`,
  preview,
  lastActiveDisplay: "2h",
  messageCount: 4,
});
const win = (label: string, over: Partial<WindowSession>): WindowSession => ({
  label,
  mode: "code",
  cwd: null,
  sessionPath: null,
  title: null,
  status: "idle",
  ...over,
});

describe("mergeSidebar", () => {
  const projects = [project("aurora-store"), project("rusty-parser")];
  const sessions = new Map([
    [
      "/Users/me/aurora-store",
      [session("a", "1"), session("a", "2"), session("a", "3"), session("a", "4")],
    ],
    ["/Users/me/rusty-parser", [session("r", "1", "Nested comment tokenizer\nmore")]],
  ]);

  // Regression: reopening a session still working in the background flashed
  // its saved ✓ until the window's first status came in.
  it("keeps a reopened working session's spinner while its window still says idle", () => {
    const path = session("a", "1").path;
    const reopenedWin = win("main", { cwd: "/Users/me/aurora-store", sessionPath: path });
    const bg = [
      {
        sessionId: "s1",
        sessionPath: path,
        cwd: "/Users/me/aurora-store",
        mode: "code" as const,
        chatAgent: "general" as const,
        title: null,
      },
    ];
    const row = (bgList: typeof bg) =>
      mergeSidebar(projects, sessions, [reopenedWin], "main", undefined, bgList)[0]!.sessions.find(
        (s) => s.path === path,
      );
    expect(row(bg)?.status).toBe("run");
    expect(row([])?.status).toBe("ok");
    expect(reopened(bg, [], [reopenedWin])).toEqual(bg);
    expect(reopened(bg, [reopenedWin], [reopenedWin])).toEqual([]);
    expect(reopened(bg, [], [{ ...reopenedWin, status: "run" }])).toEqual([]);
  });

  // Regression: a new session's file wasn't listed yet when its window left it
  // mid-run, so it vanished from the sidebar until some later reload.
  it("lists a background session its project doesn't list yet, at the top, as working", () => {
    const fresh = "/Users/me/.gg/sessions/a/new.jsonl";
    const out = mergeSidebar(projects, sessions, [], "main", undefined, [
      {
        sessionId: "s9",
        sessionPath: fresh,
        cwd: "/Users/me/aurora-store/",
        mode: "code",
        chatAgent: "general",
        title: "Fix the sidebar",
      },
      // A goal's coordinator works in its own folder, not a listed project.
      {
        sessionId: "g1",
        sessionPath: "/s/goal.jsonl",
        cwd: "/Users/me/.gg/goals/x",
        mode: "code",
        chatAgent: "general",
        title: null,
      },
    ]);
    expect(out).toHaveLength(2);
    expect(out[0]?.sessions[0]).toMatchObject({
      path: fresh,
      title: "Fix the sidebar",
      status: "run",
      windowLabel: null,
      here: false,
    });
    expect(out[0]?.busy).toBe(true);
    expect(out[0]?.sessions.filter((s) => s.path === fresh)).toHaveLength(1);
  });

  it("lists a background chat its list doesn't have yet", () => {
    const root = "/Users/me/gg-projects/.chats";
    const rows = mergeModeSessions("chat", root, [session("c", "1")], [], "main", undefined, [
      {
        sessionId: "s1",
        sessionPath: "/s/c/new.jsonl",
        cwd: root,
        mode: "chat",
        chatAgent: "general",
        title: null,
      },
    ]);
    expect(rows.map((r) => [r.session.title, r.session.status])).toEqual([
      ["Untitled session", "run"],
      ["Session 1", "ok"],
    ]);
  });

  it("shows a session working in the background (its window switched away) as working", () => {
    const path = session("a", "2").path;
    const out = mergeSidebar(projects, sessions, [], "main", undefined, [
      {
        sessionId: "s1",
        sessionPath: path,
        cwd: "/Users/me/aurora-store",
        mode: "code",
        chatAgent: "general",
        title: null,
      },
    ]);
    const row = out[0]?.sessions.find((s) => s.path === path);
    expect(row).toMatchObject({ status: "run", windowLabel: null, here: false });
    expect(out[0]?.busy).toBe(true);
    expect(out[1]?.busy).toBe(false);
  });

  it("lists recent sessions as done when no window has them open", () => {
    const out = mergeSidebar(projects, sessions, [], "main");
    expect(out.map((p) => p.name)).toEqual(["aurora-store", "rusty-parser"]);
    expect(out[0]?.sessions).toHaveLength(SIDEBAR_SESSIONS);
    expect(out[1]?.sessions[0]).toMatchObject({
      title: "Nested comment tokenizer",
      status: "ok",
      windowLabel: null,
    });
    expect(out.every((p) => !p.busy)).toBe(true);
  });

  it("shows this window's open session once, on its listed row (regression: duplicates)", () => {
    const path = session("a", "1").path;
    const out = mergeSidebar(
      projects,
      sessions,
      [win("main", { cwd: "/Users/me/aurora-store", sessionPath: path, status: "ok" })],
      "main",
    );
    const rows = out[0]?.sessions ?? [];
    expect(rows.filter((s) => s.path === path)).toHaveLength(1);
    expect(rows.find((s) => s.path === path)?.here).toBe(true);
    expect(rows).toHaveLength(SIDEBAR_SESSIONS);
  });

  it("keeps an opened archived session on its own row, in place", () => {
    const listed = session("a", "2");
    const archived = new Map([
      [
        "/Users/me/aurora-store",
        [session("a", "1"), { ...listed, path: `${listed.path}.gz` }, session("a", "3")],
      ],
    ]);
    const out = mergeSidebar(
      projects,
      archived,
      [win("main", { cwd: "/Users/me/aurora-store", sessionPath: listed.path, status: "ok" })],
      "main",
    );
    const rows = out[0]?.sessions ?? [];
    expect(rows).toHaveLength(3);
    expect(rows[1]?.here).toBe(true);
  });

  it("lays a window's live status over its listed session and marks the project busy", () => {
    const path = session("a", "2").path;
    const out = mergeSidebar(
      projects,
      sessions,
      [
        win("project-2", {
          cwd: "/Users/me/aurora-store/",
          sessionPath: path,
          title: "Checkout screens",
          status: "run",
        }),
      ],
      "main",
    );
    const row = out[0]?.sessions.find((s) => s.path === path);
    // A listed session keeps its saved title (a rename sticks); the window
    // brings its live status.
    expect(row).toMatchObject({
      title: "Session 2",
      status: "run",
      windowLabel: "project-2",
      here: false,
    });
    expect(out[0]?.busy).toBe(true);
    expect(out[0]?.sessions).toHaveLength(SIDEBAR_SESSIONS);
  });

  it("shows an open chat's whole title, not its header's short form (regression)", () => {
    const path = session("a", "2").path;
    const untitled = new Map([["/Users/me/aurora-store", [{ ...session("a", "2"), preview: "" }]]]);
    const out = mergeSidebar(
      projects,
      untitled,
      [
        win("main", {
          cwd: "/Users/me/aurora-store",
          sessionPath: path,
          title: "how do i use voice mode in code",
        }),
      ],
      "main",
    );
    expect(out[0]?.sessions[0]?.title).toBe("how do i use voice mode in code");
  });

  it("adds a window's unsaved session to its project, flagged as this window's", () => {
    const out = mergeSidebar(
      projects,
      sessions,
      [win("main", { cwd: "/Users/me/rusty-parser", status: "ask" })],
      "main",
    );
    expect(out[1]?.sessions[0]).toMatchObject({
      title: "New session",
      path: null,
      status: "ask",
      here: true,
    });
  });

  it("gives a window in an unlisted folder a group of its own, first", () => {
    const out = mergeSidebar(
      projects,
      sessions,
      [win("project-3", { cwd: "/tmp/scratch", status: "run", mode: "code" })],
      "main",
    );
    expect(out[0]).toMatchObject({ name: "scratch", busy: true });
    expect(out[0]?.sessions[0]?.mode).toBe("code");
  });

  it("keeps Chat, Motion and Goal windows out of the projects (regression: GG Chat as a project)", () => {
    const out = mergeSidebar(
      projects,
      sessions,
      [
        win("main", { cwd: "/Users/me/gg-projects/GG Chat", status: "ok", mode: "chat" }),
        win("project-2", { cwd: "/Users/me/gg-projects/GG Motion", status: "run", mode: "motion" }),
        win("project-3", { cwd: "/Users/me/aurora-store", status: "run", mode: "goal" }),
      ],
      "main",
    );
    expect(out.map((p) => p.name)).toEqual(["aurora-store", "rusty-parser"]);
    expect(out.every((p) => !p.busy)).toBe(true);
  });

  it("keeps an opened session's done mark until it does something (regression)", () => {
    const path = session("a", "1").path;
    const opened = (status: "idle" | "run") =>
      mergeSidebar(
        projects,
        sessions,
        [win("main", { cwd: "/Users/me/aurora-store", sessionPath: path, status })],
        "main",
      )[0]?.sessions.find((s) => s.path === path)?.status;
    expect(opened("idle")).toBe("ok");
    expect(opened("run")).toBe("run");
  });
});

describe("mode lists", () => {
  it("lists chats with this window's open chat marked, once", () => {
    const root = "/Users/me/gg-projects/.chats";
    const a = session("c", "1", "Plan the launch");
    const rows = mergeModeSessions(
      "chat",
      root,
      [a, session("c", "2", "Write the post")],
      [
        win("main", { mode: "chat", cwd: root, sessionPath: a.path, status: "run" }),
        win("project-2", { mode: "code", cwd: root, sessionPath: a.path }),
      ],
      "main",
    );
    expect(rows.map((r) => r.session.title)).toEqual(["Plan the launch", "Write the post"]);
    expect(rows[0]?.session).toMatchObject({ here: true, status: "run", mode: "chat" });
    expect(rows[0]?.project.path).toBe(root);
  });

  it("lists goals by name, each opening in its own folder, with live status", () => {
    const goal = (id: string, status: "running" | "idle" | "interrupted") => ({
      id,
      name: `Goal ${id}`,
      goal: "Ship it",
      context: [],
      path: `/Users/me/.gg/goals/${id}`,
      createdAt: "",
      lastActiveMs: 0,
      lastActiveDisplay: "1h",
      latestSessionPath: `/s/${id}.jsonl`,
      status,
    });
    const rows = mergeGoals(
      [goal("a", "idle"), goal("b", "interrupted")],
      [win("project-3", { mode: "goal", cwd: "/Users/me/.gg/goals/a", status: "run" })],
      "main",
    );
    expect(rows[0]?.session).toMatchObject({
      title: "Goal a",
      status: "run",
      windowLabel: "project-3",
    });
    expect(rows[0]?.project.path).toBe("/Users/me/.gg/goals/a");
    expect(rows[1]?.session.status).toBe("ask");
  });
});

describe("useBackgroundSessions", () => {
  it("reads the list again when a window switches session, so the session it left shows as working", async () => {
    const { renderHook, waitFor } = await import("@testing-library/react");
    const { invoke } = await import("@tauri-apps/api/core");
    const { useBackgroundSessions } = await import("./useWindowSessions");
    const left = "/Users/me/.gg/sessions/a/left.jsonl";
    let background: unknown[] = [];
    vi.mocked(invoke).mockImplementation(async (cmd: string) => {
      if (cmd === "sidecar_port") return 1234;
      if (cmd === "agent_background_sessions") return { sessions: background };
      return null;
    });
    const { result, rerender } = renderHook(({ ws }) => useBackgroundSessions(ws), {
      initialProps: { ws: [win("main", { sessionPath: left, status: "run" })] },
    });
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("agent_background_sessions"));
    expect(result.current).toEqual([]);
    // The broadcast went out while this window was between sessions; it only sees the switch.
    background = [
      { sessionId: "s1", sessionPath: left, cwd: "/a", mode: "code", chatAgent: "general" },
    ];
    rerender({ ws: [win("main", { sessionPath: "/Users/me/.gg/sessions/a/next.jsonl" })] });
    await waitFor(() => expect(result.current).toHaveLength(1));
    expect(result.current[0]?.sessionPath).toBe(left);
  });
});

describe("useBackgroundSessions handoff", () => {
  it("keeps a session a window left mid-run working until the list is read again", async () => {
    const { renderHook, waitFor } = await import("@testing-library/react");
    const { invoke } = await import("@tauri-apps/api/core");
    const { useBackgroundSessions } = await import("./useWindowSessions");
    const left = "/Users/me/.gg/sessions/a/left.jsonl";
    let answer: (v: unknown) => void = () => {};
    vi.mocked(invoke).mockClear();
    vi.mocked(invoke).mockImplementation(async (cmd: string) => {
      if (cmd === "sidecar_port") return 1234;
      if (cmd === "agent_background_sessions") return new Promise((r) => (answer = r));
      return null;
    });
    const { result, rerender } = renderHook(({ ws }) => useBackgroundSessions(ws), {
      initialProps: { ws: [win("main", { sessionPath: left, cwd: "/a", status: "run" })] },
    });
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("agent_background_sessions"));
    rerender({ ws: [win("main", { sessionPath: "/Users/me/.gg/sessions/a/next.jsonl" })] });
    // Before the re-read answers, the session it left still counts as working: no ✓ flash.
    expect(result.current.map((b) => b.sessionPath)).toEqual([left]);
    // It finished meanwhile: the fresh list drops it.
    const reads = () =>
      vi.mocked(invoke).mock.calls.filter(([c]) => c === "agent_background_sessions").length;
    await waitFor(() => expect(reads()).toBe(2));
    answer({ sessions: [] });
    await waitFor(() => expect(result.current).toEqual([]));
  });
});

describe("pinned rows", () => {
  const marksWith = (pinned: string[], pinnedProjects: string[] = []) => ({
    pinned: new Set(pinned),
    archived: new Set<string>(),
    showArchived: false,
    pinnedProjects,
  });

  it("keeps every pinned session and pinned project, past the recent few", async () => {
    const { SIDEBAR_PROJECTS } = await import("./useWindowSessions");
    const many = Array.from({ length: SIDEBAR_PROJECTS + 2 }, (_, i) => project(`p${i}`));
    const last = many[many.length - 1]!;
    const own = Array.from({ length: SIDEBAR_SESSIONS + 2 }, (_, i) => session("last", `s${i}`));
    const pinnedOld = own[own.length - 1]!.path;
    const merged = mergeSidebar(
      many,
      new Map([[last.path, own]]),
      [],
      "main",
      marksWith([pinnedOld], [last.path]),
    );
    const listed = merged.find((p) => p.path === last.path);
    expect(merged).toHaveLength(SIDEBAR_PROJECTS + 1);
    expect(listed?.sessions).toHaveLength(SIDEBAR_SESSIONS + 1);
    expect(listed?.sessions.find((s) => s.path === pinnedOld)?.pinned).toBe(true);
  });

  it("pins goals by id, first, and shows one working in the background as working", () => {
    const goal = (id: string, path: string) => ({
      id,
      name: id,
      goal: "",
      context: [],
      path,
      createdAt: "",
      lastActiveMs: 0,
      lastActiveDisplay: "1h",
      latestSessionPath: null,
      status: "idle" as const,
    });
    const rows = mergeGoals(
      [goal("a", "/g/a"), goal("b", "/g/b")],
      [],
      "main",
      marksWith(["goal:b"]),
      [
        {
          sessionId: "s",
          sessionPath: null,
          cwd: "/g/a/",
          mode: "code",
          chatAgent: "general",
          title: null,
        },
      ],
    );
    expect(rows.map((r) => [r.session.key, r.session.pinned, r.session.status])).toEqual([
      ["b", true, "ok"],
      ["a", undefined, "run"],
    ]);
    expect(rows.every((r) => r.session.goal)).toBe(true);
  });
});

describe("useBackgroundSessions tray feed", () => {
  it("tells the tray the daemon's list once it has read it", async () => {
    const { renderHook, waitFor } = await import("@testing-library/react");
    const { invoke } = await import("@tauri-apps/api/core");
    const { useBackgroundSessions } = await import("./useWindowSessions");
    vi.mocked(invoke).mockClear();
    const sessions = [
      { sessionId: "s1", sessionPath: "/s/a.jsonl", cwd: "/a", mode: "code", chatAgent: "general" },
    ];
    vi.mocked(invoke).mockImplementation(async (cmd: string) => {
      if (cmd === "sidecar_port") return 1234;
      if (cmd === "agent_background_sessions") return { sessions };
      return null;
    });
    const none: WindowSession[] = [];
    renderHook(() => useBackgroundSessions(none));
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("set_tray_background", { sessions }));
    // Never the empty list it starts with.
    expect(invoke).not.toHaveBeenCalledWith("set_tray_background", { sessions: [] });
  });
});
