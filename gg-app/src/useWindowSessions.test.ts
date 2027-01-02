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

import { NO_MARKS, sessionKey } from "./session-marks";
import type { DiscoveredProject, GoalSummary, RecentSession, WindowSession } from "./agent";
import {
  pendingOpenLanded,
  withParkedNew,
  withoutParked,
  withPendingOpen,
  withPendingOpenRows,
  type PendingOpen,
  type SidebarProject,
  type SidebarSession,
  SIDEBAR_PROJECTS,
  SIDEBAR_SESSIONS,
  continuedSidebar,
  sidebarProjectList,
  prefetchLimit,
  withPage,
  mergeGoals,
  goalStatus,
  savedStatus,
  mergeModeSessions,
  mergeSidebar,
  outcomeStatus,
  handedOff,
  reopened,
  shouldReread,
  unlistedKey,
} from "./useWindowSessions";

const project = (name: string): DiscoveredProject => ({
  name,
  path: `/Users/me/${name}`,
  lastActiveMs: Date.now(),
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

  // Regression: opening a 5h-old session relabelled its row "now".
  it("keeps an opened session's listed time until it does something", () => {
    const opened = session("a", "3");
    const rowOf = (status: WindowSession["status"]) =>
      mergeSidebar(
        projects,
        sessions,
        [win("main", { cwd: "/Users/me/aurora-store", sessionPath: opened.path, status })],
        "main",
      )[0]!.sessions.find((s) => s.path === opened.path);
    expect(rowOf("idle")).toMatchObject({ here: true, when: "2h" });
    expect(rowOf("run")).toMatchObject({ here: true, when: "now" });
  });

  // Regression: a Fix all session runs in a GG-made worktree that its project
  // lists. Opening one left its row a plain ✓, never highlighted, because the
  // window's folder (the worktree) is no listed project.
  describe("a session in the project's worktree", () => {
    const tree = "/Users/me/.gg/worktrees/aurora-1a2b/gg-fix-all-1155";
    const step = session("wt", "step1");
    const listed = new Map([["/Users/me/aurora-store", [step, session("a", "1")]]]);
    const only = (out: ReturnType<typeof mergeSidebar>) => {
      expect(out.map((p) => p.path)).toEqual(["/Users/me/aurora-store"]);
      return out[0]!.sessions;
    };

    it("highlights the row this window opened", () => {
      const out = mergeSidebar(
        [project("aurora-store")],
        listed,
        [win("main", { cwd: tree, sessionPath: step.path, status: "run" })],
        "main",
      );
      const row = only(out).find((s) => s.path === step.path);
      expect(row).toMatchObject({ here: true, status: "run", windowLabel: "main" });
    });

    it("puts the run's next, unlisted session at the top of its project", () => {
      const next = "/Users/me/.gg/sessions/wt/step2.jsonl";
      const out = mergeSidebar(
        [project("aurora-store")],
        listed,
        [win("main", { cwd: tree, sessionPath: next, status: "run" })],
        "main",
      );
      expect(only(out)[0]).toMatchObject({ path: next, here: true, status: "run" });
    });

    it("keeps the open session listed when archived, flagged so it can be unarchived", () => {
      const marks = { ...NO_MARKS, archived: new Set([sessionKey(step.path)]) };
      const out = mergeSidebar(
        [project("aurora-store")],
        listed,
        [win("main", { cwd: tree, sessionPath: step.path })],
        "main",
        marks,
      );
      expect(only(out).find((s) => s.path === step.path)).toMatchObject({
        here: true,
        archived: true,
      });
    });

    it("places a run's first session by the project it names, before any is listed", () => {
      const first = "/Users/me/.gg/sessions/wt2/first.jsonl";
      const fresh = "/Users/me/.gg/worktrees/aurora-1a2b/gg-fix-all-1300";
      const named = { ggWorktreeOf: "/Users/me/aurora-store/" };
      const bgRun = {
        sessionId: "fix",
        sessionPath: first,
        cwd: fresh,
        mode: "code" as const,
        chatAgent: "general" as const,
        title: "Fix all",
        ...named,
      };
      const left = mergeSidebar([project("aurora-store")], listed, [], "main", undefined, [bgRun]);
      expect(only(left)[0]).toMatchObject({ path: first, status: "run" });
      const opened = mergeSidebar(
        [project("aurora-store")],
        listed,
        [win("main", { cwd: fresh, sessionPath: first, status: "run", ...named })],
        "main",
      );
      expect(only(opened)[0]).toMatchObject({ path: first, here: true, status: "run" });
    });

    it("leaves a worktree of the user's own in a group of its own", () => {
      const own = "/Users/me/aurora-feature";
      const out = mergeSidebar(
        [project("aurora-store")],
        listed,
        [win("main", { cwd: own, sessionPath: "/Users/me/.gg/sessions/own/1.jsonl" })],
        "main",
      );
      expect(out.map((p) => p.path)).toEqual([own, "/Users/me/aurora-store"]);
      expect(out[0]!.sessions[0]?.here).toBe(true);
    });

    it("finds the project from a session past the rows shown", () => {
      const shownFirst = new Map([
        ["/Users/me/aurora-store", [session("a", "1"), session("a", "2"), step]],
      ]);
      const next = "/Users/me/.gg/sessions/wt/step2.jsonl";
      const out = mergeSidebar(
        [project("aurora-store")],
        shownFirst,
        [win("main", { cwd: tree, sessionPath: next, status: "run" })],
        "main",
        undefined,
        [],
        () => 2,
      );
      expect(only(out)[0]).toMatchObject({ path: next, here: true });
    });

    it("reads the lists again for the run's new session, and hands it off with its project", () => {
      const next = "/Users/me/.gg/sessions/wt/step2.jsonl";
      const known = new Set([sessionKey(step.path)]);
      const w = win("main", { cwd: tree, sessionPath: next, status: "run" });
      expect(unlistedKey([w], known, ["/Users/me/aurora-store"])).toContain("step2.jsonl");
      const named = {
        ...w,
        sessionPath: "/elsewhere/x.jsonl",
        ggWorktreeOf: "/Users/me/aurora-store",
      };
      expect(unlistedKey([named], known, ["/Users/me/aurora-store"])).toContain("x.jsonl");
      expect(
        unlistedKey([{ ...named, ggWorktreeOf: null }], known, ["/Users/me/aurora-store"]),
      ).toBe("");
      expect(
        handedOff([{ ...w, ggWorktreeOf: "/Users/me/aurora-store" }], [])[0]?.ggWorktreeOf,
      ).toBe("/Users/me/aurora-store");
    });

    it("lists its unlisted background session under the project", () => {
      const next = "/Users/me/.gg/sessions/wt/step2.jsonl";
      const out = mergeSidebar([project("aurora-store")], listed, [], "main", undefined, [
        {
          sessionId: "fix",
          sessionPath: next,
          cwd: tree,
          mode: "code",
          chatAgent: "general",
          title: "Fix all",
        },
      ]);
      expect(only(out)[0]).toMatchObject({ path: next, status: "run", here: false });
    });
  });

  // Regression: reopening a session still working in the background flashed
  // its saved ✓ until the window's first status came in.
  it("keeps a reopened working session's spinner and caption while its window still says idle", () => {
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
        caption: "Checking the layout",
      },
    ];
    const row = (bgList: typeof bg) =>
      mergeSidebar(projects, sessions, [reopenedWin], "main", undefined, bgList)[0]!.sessions.find(
        (s) => s.path === path,
      );
    expect(row(bg)).toMatchObject({ status: "run", caption: "Checking the layout" });
    const live = { ...reopenedWin, status: "run" as const, caption: "Checking the tests" };
    expect(
      mergeSidebar(projects, sessions, [live], "main", undefined, bg)[0]!.sessions[0]!.caption,
    ).toBe(live.caption);
    expect(handedOff([live], [])[0]?.caption).toBe(live.caption);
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

  it("shows a background session waiting on a plan review as plan", () => {
    const path = session("a", "2").path;
    const out = mergeSidebar(projects, sessions, [], "main", undefined, [
      {
        sessionId: "s1",
        sessionPath: path,
        cwd: "/Users/me/aurora-store",
        mode: "code",
        chatAgent: "general",
        title: null,
        status: "plan",
      },
    ]);
    expect(out[0]?.sessions.find((s) => s.path === path)?.status).toBe("plan");
    expect(
      handedOff([win("main", { cwd: "/p", sessionPath: path, status: "plan" })], [])[0]?.status,
    ).toBe("plan");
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
    // Cut off mid-work: × like a stopped run, not a question.
    expect(rows[1]?.session.status).toBe("stop");
  });
});

// Regression: a stopped session showed ✓, and a goal's ✓ vanished on switching away.
describe("saved session marks", () => {
  const recent = (lastRun?: RecentSession["lastRun"]): RecentSession => ({
    id: "s",
    path: "/s/s.jsonl",
    preview: "Hi",
    lastActiveDisplay: "1h",
    messageCount: 2,
    ...(lastRun ? { lastRun } : {}),
  });
  it("marks a session by how its last run ended", () => {
    expect(savedStatus(recent("completed"))).toBe("ok");
    expect(savedStatus(recent("unverified"))).toBe("ok");
    expect(savedStatus(recent())).toBe("ok");
    expect(savedStatus(recent("failed"))).toBe("bad");
    expect(savedStatus(recent("aborted"))).toBe("stop");
    expect(savedStatus(recent("unfinished"))).toBe("stop");
  });
  it("keeps a briefing goal's ✓ once it has replied, and × once stopped", () => {
    const goal = (over: Partial<GoalSummary>): GoalSummary => ({
      id: "g",
      name: "G",
      goal: "g",
      context: [],
      path: "/g",
      createdAt: "",
      lastActiveMs: 0,
      lastActiveDisplay: "",
      latestSessionPath: null,
      status: "briefing",
      ...over,
    });
    expect(goalStatus(goal({}))).toBe("idle");
    expect(goalStatus(goal({ latestSessionPath: "/g/s.jsonl" }))).toBe("ok");
    expect(goalStatus(goal({ latestSessionPath: "/g/s.jsonl", stopped: true }))).toBe("stop");
    expect(goalStatus(goal({ status: "running", stopped: true }))).toBe("run");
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
    ...NO_MARKS,
    pinned: new Set(pinned),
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
  it("chimes for a second run after the leader missed its detach broadcast", async () => {
    const { renderHook, act, waitFor } = await import("@testing-library/react");
    const agent = await import("./agent");
    const { useBackgroundSessions } = await import("./useWindowSessions");
    const { noteBackgroundSessions } = await import("./session-alerts");
    const sound = vi.spyOn(await import("./sounds"), "playSound").mockImplementation(() => {});
    const task = {
      sessionId: "again",
      sessionPath: "/s/repeat.jsonl",
      mode: "code",
      chatAgent: "general",
      cwd: "/p",
      title: "Repeat",
    } as const;
    const end = { sessionPath: task.sessionPath, outcome: "completed" } as const;
    noteBackgroundSessions([], [end]);
    const events = vi.spyOn(agent, "subscribe").mockReturnValue(() => {});
    const read = vi.spyOn(agent, "listBackgroundSessions").mockResolvedValue([task]);
    const windows = [win("main", { sessionPath: "/s/other.jsonl" })];
    const { result, unmount } = renderHook(() => useBackgroundSessions(windows));
    try {
      await waitFor(() => expect(result.current).toEqual([task]));
      const emit = events.mock.calls[0]![0];
      act(() => emit({ type: "background_sessions", data: { sessions: [], ended: [end] } }));
      expect(sound).toHaveBeenCalledExactlyOnceWith("done");
    } finally {
      unmount();
      read.mockRestore();
      events.mockRestore();
      sound.mockRestore();
    }
  });

  it("does not put a finished run back in the tray after a newer broadcast", async () => {
    const { renderHook, act } = await import("@testing-library/react");
    const agent = await import("./agent");
    const { useBackgroundSessions } = await import("./useWindowSessions");
    const running = {
      sessionId: "a",
      sessionPath: "/s/a.jsonl",
      cwd: "/a",
      title: null,
      mode: "code",
      chatAgent: "general",
    } as const;
    let resolve!: (sessions: [typeof running]) => void;
    const pending = new Promise<[typeof running]>((r) => (resolve = r));
    const read = vi.spyOn(agent, "listBackgroundSessions").mockReturnValue(pending);
    const events = vi.spyOn(agent, "subscribe").mockReturnValue(() => {});
    const tray = vi.spyOn(agent, "setTrayBackground").mockResolvedValue(undefined);
    const windows: WindowSession[] = [];
    const { result, unmount } = renderHook(() => useBackgroundSessions(windows));
    try {
      const emit = events.mock.calls[0]![0];
      act(() => emit({ type: "background_sessions", data: { sessions: [running] } }));
      act(() => emit({ type: "background_sessions", data: { sessions: [] } }));
      await act(async () => resolve([running]));
      expect(result.current).toEqual([]);
      expect(tray.mock.calls).toEqual([[[running]], [[]]]);
    } finally {
      unmount();
      tray.mockRestore();
      events.mockRestore();
      read.mockRestore();
    }
  });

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

describe("re-reading unlisted sessions", () => {
  const dir = "/Users/me/app";
  const fresh = "/Users/me/.gg/sessions/app/new.jsonl";
  const open = (status: WindowSession["status"], sessionPath: string | null = fresh) =>
    win("main", { cwd: dir, sessionPath, status });

  it("reads again as a new session's status moves on, until it's listed", () => {
    const none = new Set<string>();
    const idle = unlistedKey([open("idle")], none, [dir]);
    const running = unlistedKey([open("run")], none, [dir]);
    expect(idle).not.toBe(running);
    expect(shouldReread(idle, running, none)).toBe(true);
    const listed = new Set([fresh]);
    expect(unlistedKey([open("ok")], listed, [dir])).toBe("");
    expect(shouldReread(running, "", listed)).toBe(false);
  });

  it("reads again when the window leaves a session the lists never picked up", () => {
    const known = new Set(["/Users/me/.gg/sessions/app/old.jsonl"]);
    const before = unlistedKey([open("ok")], known, [dir]);
    const after = unlistedKey([open("idle", "/Users/me/.gg/sessions/app/old.jsonl")], known, [dir]);
    expect(after).toBe("");
    expect(shouldReread(before, after, known)).toBe(true);
  });

  it("ignores windows outside the listed projects and other modes", () => {
    const none = new Set<string>();
    expect(unlistedKey([win("a", { cwd: "/elsewhere", sessionPath: fresh })], none, [dir])).toBe(
      "",
    );
    expect(
      unlistedKey([win("b", { cwd: dir, sessionPath: fresh, mode: "chat" })], none, [dir]),
    ).toBe("");
  });
});

// Regression: a project listed its newest 3 and nothing older could be reached.
describe("show more", () => {
  const p = project("app");
  const five = ["1", "2", "3", "4", "5"].map((id) => session("app", id));

  it("lists as many of a project's sessions as its depth, and says when there are more", () => {
    const lists = { projects: [p], sessions: new Map([[p.path, five]]), more: new Set([p.path]) };
    const [shallow] = continuedSidebar(lists, [], NO_MARKS, [], new Map(), "main");
    expect(shallow!.sessions).toHaveLength(SIDEBAR_SESSIONS);
    expect(shallow!.more).toBe(true);
    const [deep] = continuedSidebar(lists, [], NO_MARKS, [], new Map(), "main", () => 13);
    expect(deep!.sessions).toHaveLength(5);
  });

  it("still lists a session open in a window past the depth", () => {
    const [proj] = mergeSidebar(
      [p],
      new Map([[p.path, five]]),
      [win("main", { cwd: p.path, sessionPath: five[4]!.path, status: "ask" })],
      "main",
    );
    expect(proj!.sessions.find((s) => s.path === five[4]!.path)).toMatchObject({ here: true });
  });
});

// Regression: a left session waiting on a plan decision showed a ✓ instead of ?.
describe("sessions waiting on you in the background", () => {
  const p = project("app");
  const s1 = session("app", "1");
  const waiting = {
    sessionId: "x",
    sessionPath: s1.path,
    cwd: p.path,
    mode: "code" as const,
    chatAgent: "general" as const,
    title: null,
    status: "ask" as const,
  };

  it("keeps a listed session's ? after its window leaves it", () => {
    const [proj] = mergeSidebar([p], new Map([[p.path, [s1]]]), [], "main", undefined, [waiting]);
    expect(proj!.sessions[0]).toMatchObject({ path: s1.path, status: "ask" });
    expect(proj!.busy).toBe(false);
  });

  // Regression: Play's captain showed in Code's projects by its folder, with its chat under it.
  it("never lists a Play window, or hands one off", () => {
    const lead = win("main", {
      mode: "play",
      cwd: "/Users/me/.gg/play/channels/web",
      sessionPath: "/Users/me/.gg/sessions/web/hi.jsonl",
      title: "hi",
      status: "run",
    });
    const merged = mergeSidebar([p], new Map([[p.path, [s1]]]), [lead], "main");
    expect(merged.map((x) => x.path)).toEqual([p.path]);
    expect(handedOff([lead], [win("main", {})])).toEqual([]);
  });

  it("hands a window's waiting session off as waiting", () => {
    const gone = handedOff(
      [win("main", { cwd: p.path, sessionPath: s1.path, status: "ask" })],
      [win("main", { cwd: p.path, sessionPath: null })],
    );
    expect(gone).toMatchObject([{ sessionPath: s1.path, status: "ask" }]);
  });
});

// Regression: Accept swapped the row's file, so it re-entered and briefly doubled.
describe("continuedSidebar", () => {
  it("distinguishes a pending project from an empty one without hiding live rows", () => {
    const projects = [project("pending"), project("empty"), project("live")];
    const lists = { projects, sessions: new Map([[projects[1]!.path, []]]) };
    const rows = continuedSidebar(
      lists,
      [win("main", { cwd: projects[2]!.path, sessionPath: "/s/live.jsonl" })],
      NO_MARKS,
      [],
      new Map(),
    );
    expect(rows.map((row) => row.name)).toEqual(["empty", "live"]);
    expect(rows[1]!.sessions[0]?.path).toBe("/s/live.jsonl");
  });

  it("keeps one row with one key while the window still reports the plan's file", () => {
    const p = project("app");
    const plan = session("app", "plan", "so yeah");
    const build = `${plan.path.replace("plan", "build")}`;
    const lists = { projects: [p], sessions: new Map([[p.path, [plan]]]) };
    const continued = new Map([[plan.path, build]]);
    const before = continuedSidebar(
      lists,
      [win("main", { cwd: p.path, sessionPath: plan.path, status: "ask" })],
      NO_MARKS,
      [],
      new Map(),
      "main",
    );
    const after = continuedSidebar(
      lists,
      [win("main", { cwd: p.path, sessionPath: plan.path, status: "run" })],
      NO_MARKS,
      [],
      continued,
      "main",
    );
    expect(after[0]!.sessions).toHaveLength(1);
    expect(after[0]!.sessions[0]).toMatchObject({ path: build, here: true, status: "run" });
    expect(after[0]!.sessions[0]!.key).toBe(before[0]!.sessions[0]!.key);
  });
  // Regression: the plan's file, still waiting on Accept, was taken as left and listed as "Needs you".
  it("doesn't hand off a waiting plan whose conversation moved on in the same window", () => {
    const p = project("app");
    const plan = session("app", "plan", "so yeah");
    const build = plan.path.replace("plan", "build");
    const continued = new Map([[plan.path, build]]);
    const gone = handedOff(
      [win("main", { cwd: p.path, sessionPath: plan.path, status: "ask", title: "plan mode on" })],
      [win("main", { cwd: p.path, sessionPath: build, status: "run" })],
      continued,
    );
    expect(gone).toEqual([]);
    const stale = {
      ...handedOff(
        [
          win("main", {
            cwd: p.path,
            sessionPath: plan.path,
            status: "ask",
            title: "plan mode on",
          }),
        ],
        [win("main", { cwd: p.path, sessionPath: build, status: "run" })],
      )[0]!,
    };
    const out = continuedSidebar(
      { projects: [p], sessions: new Map([[p.path, [plan]]]) },
      [win("main", { cwd: p.path, sessionPath: build, status: "run" })],
      NO_MARKS,
      [stale],
      continued,
      "main",
    );
    expect(out[0]!.sessions.map((s) => s.path)).toEqual([build]);
  });
});

// Regression: "Show more" waited ~1-2s for every project to be read again.
describe("reading ahead for Show more", () => {
  it("reads a step past what a project shows, up to the cap", () => {
    expect(prefetchLimit(new Map(), "/p")).toBe(13);
    expect(prefetchLimit(new Map([["/p", 13]]), "/p/")).toBe(23);
    expect(prefetchLimit(new Map([["/p", 100]]), "/p")).toBe(100);
  });

  it("swaps one project's page in without touching the others", () => {
    const a = [session("a", "1")];
    const b = [session("b", "1")];
    const lists = {
      sessions: new Map([
        ["/a", a],
        ["/b", b],
      ]),
      known: new Set([sessionKey(a[0]!.path), sessionKey(b[0]!.path)]),
      more: new Set(["/a"]),
    };
    const fresh = [session("a", "1"), session("a", "2")];
    const next = withPage(lists, "/a", { sessions: fresh, hasMore: false });
    expect(next.sessions.get("/a")).toBe(fresh);
    expect(next.sessions.get("/b")).toBe(b);
    expect(next.known.has(sessionKey(fresh[1]!.path))).toBe(true);
    expect(next.more.has("/a")).toBe(false);
  });
});

describe("withPendingOpen (a clicked session lights up before it has opened)", () => {
  const row = (path: string, here = false): SidebarSession => ({
    key: path,
    title: path,
    path,
    status: "ok",
    windowLabel: null,
    here,
    mode: "code",
    when: "now",
  });
  const project = (path: string, sessions: SidebarSession[]): SidebarProject => ({
    name: path,
    path,
    sessions,
    busy: false,
  });
  const pending = (session: SidebarSession, projectPath = "/p"): PendingOpen => ({
    session,
    projectPath,
  });

  it("makes the clicked row this window's own, and opening; no other row is", () => {
    const projects = [project("/p", [row("/s/a", true), row("/s/b")])];
    const out = withPendingOpen(projects, pending(row("/s/b")));
    expect(out[0]!.sessions.map((s) => [s.path, s.here, s.opening ?? false])).toEqual([
      ["/s/a", false, false],
      ["/s/b", true, true],
    ]);
    // The lists it was given are left as they were.
    expect(projects[0]!.sessions[0]!.here).toBe(true);
  });

  it("keeps a clicked working session working while it attaches here", () => {
    const clicked = { ...row("/s/b"), status: "run" as const, caption: "Testing" };
    // Gone from the background list, not yet reported by this window: its saved ✓.
    const between = withPendingOpen([project("/p", [row("/s/b")])], pending(clicked));
    expect(between[0]!.sessions[0]).toMatchObject({ status: "run", caption: "Testing" });
    // Once the window reports it, the window's word wins.
    const reported = { ...row("/s/b"), windowLabel: "main", status: "ok" as const };
    const landed = withPendingOpen([project("/p", [reported])], pending(clicked));
    expect(landed[0]!.sessions[0]!.status).toBe("ok");
    expect(landed[0]!.sessions[0]!.caption).toBeUndefined();
  });

  it("lists a session this window left unsent at the top of its project, until a list or window has it", () => {
    const left = { cwd: "/p/", sessionPath: "/s/new" };
    const parked = withParkedNew([project("/p", [row("/s/a", true)])], [left]);
    expect(parked[0]!.sessions.map((s) => [s.path, s.title, s.parked ?? false])).toEqual([
      ["/s/new", "New session", true],
      ["/s/a", "/s/a", false],
    ]);
    // Clicked, it reopens that same session (its draft is keyed by it).
    const pend = pending(parked[0]!.sessions[0]!);
    const back = { ...row("/s/new", true), windowLabel: "main" };
    expect(withParkedNew([project("/p", [back])], [left])[0]!.sessions).toEqual([back]);
    expect(pendingOpenLanded([project("/p", [back])], [], pend)).toBe(true);
    // Its folder no longer listed: it gets a group of its own.
    expect(withParkedNew([], [{ cwd: "/q", sessionPath: "/s/q" }])[0]!.path).toBe("/q");
  });

  it("does not add a second row when leaving the original file of a continued session", () => {
    const moved = { ...row("/s/current"), key: "/s/original" };
    const out = withParkedNew(
      [project("/p", [moved])],
      [{ cwd: "/p", sessionPath: "/s/original" }],
    );
    expect(out[0]!.sessions).toEqual([moved]);
  });

  it("hides an archived parked row unless archived rows are shown, and flags its marks", () => {
    const left = [{ cwd: "/p", sessionPath: "/s/new" }];
    const archived = { ...NO_MARKS, archived: new Set([sessionKey("/s/new")]) };
    expect(withParkedNew([project("/p", [])], left, archived)[0]!.sessions).toEqual([]);
    const shown = withParkedNew([project("/p", [])], left, { ...archived, showArchived: true });
    expect(shown[0]!.sessions[0]).toMatchObject({ path: "/s/new", archived: true });
    const pinned = { ...NO_MARKS, pinned: new Set([sessionKey("/s/new")]) };
    expect(withParkedNew([project("/p", [])], left, pinned)[0]!.sessions[0]).toMatchObject({
      pinned: true,
    });
  });

  it("drops a deleted session's parked row, keeping the others", () => {
    const parked = [
      { cwd: "/p", sessionPath: "/s/gone" },
      { cwd: "/p", sessionPath: "/s/kept" },
    ];
    expect(withoutParked(parked, "/s/gone")).toEqual([{ cwd: "/p", sessionPath: "/s/kept" }]);
    expect(
      withParkedNew([project("/p", [])], withoutParked(parked, "/s/gone"))[0]!.sessions.map(
        (s) => s.path,
      ),
    ).toEqual(["/s/kept"]);
    expect(withoutParked(parked, "/s/other")).toBe(parked);
  });

  it("lists a clicked session its project doesn't show yet at the top", () => {
    const out = withPendingOpen([project("/p", [row("/s/a", true)])], pending(row("/s/old")));
    expect(out[0]!.sessions.map((s) => [s.path, s.here])).toEqual([
      ["/s/old", true],
      ["/s/a", false],
    ]);
  });

  it("marks Chat, Motion and Goal rows too", () => {
    const p = project("/chats", []);
    const rows = [
      { session: { ...row("/c/1", true), mode: "chat" as const }, project: p },
      { session: { ...row("/c/2"), mode: "chat" as const }, project: p },
    ];
    const out = withPendingOpenRows(rows, pending(rows[1]!.session, "/chats"));
    expect(out.map((r) => [r.session.path, r.session.here, r.session.opening ?? false])).toEqual([
      ["/c/1", false, false],
      ["/c/2", true, true],
    ]);
  });

  it("clears this window from the row it is leaving, so it never reads as open in another window", () => {
    const leaving = { ...row("/c/new", true), windowLabel: "main", mode: "chat" as const };
    const p = project("/chats", []);
    const rows = [
      { session: leaving, project: p },
      { session: { ...row("/c/2"), mode: "chat" as const }, project: p },
    ];
    const out = withPendingOpenRows(rows, pending(rows[1]!.session, "/chats"));
    expect(out[0]!.session).toMatchObject({ here: false, windowLabel: null });
    const code = withPendingOpen([project("/p", [leaving, row("/s/b")])], pending(row("/s/b")));
    expect(code[0]!.sessions[0]).toMatchObject({ here: false, windowLabel: null });
  });

  it("is done once the window reports the clicked session as its own", () => {
    const clicked = pending(row("/s/b"));
    expect(pendingOpenLanded([project("/p", [row("/s/a", true), row("/s/b")])], [], clicked)).toBe(
      false,
    );
    expect(pendingOpenLanded([project("/p", [row("/s/a"), row("/s/b", true)])], [], clicked)).toBe(
      true,
    );
  });
});

describe("a background run that just ended", () => {
  // Regression: a new session left mid-run vanished from the sidebar when its
  // run ended before the lists had read it, and a listed one flashed ✗ (its
  // listing still said unfinished) until the lists were read again.
  const p = project("aurora-store");
  const ended = (path: string, status: "ok" | "bad" | "stop") => ({
    session: {
      sessionId: "s1",
      sessionPath: path,
      cwd: p.path,
      mode: "code" as const,
      chatAgent: "general" as const,
      title: "yo",
      status: "run" as const,
    },
    status,
  });

  it("keeps an unlisted session's row, marked with how it ended", () => {
    const [proj] = mergeSidebar(
      [p],
      new Map([[p.path, []]]),
      [],
      "main",
      undefined,
      [],
      undefined,
      [ended("/s/new.jsonl", "ok")],
    );
    expect(proj!.sessions.map((s) => [s.title, s.status])).toEqual([["yo", "ok"]]);
  });

  it("keeps the result when the window leaves a project not listed yet", () => {
    const done = { ...ended("/s/new.jsonl", "stop"), fromWindow: true };
    const rows = mergeSidebar([], new Map(), [], "main", NO_MARKS, [], undefined, [done]);
    expect(rows).toMatchObject([
      { path: p.path, sessions: [{ path: done.session.sessionPath, status: "stop" }] },
    ]);
  });

  it("does not invent a Code project for a Goal that finished in the background", () => {
    const goal = ended("/s/goal.jsonl", "ok");
    goal.session.cwd = "/Users/me/.gg/goals/a";
    expect(mergeSidebar([], new Map(), [], "main", NO_MARKS, [], undefined, [goal])).toEqual([]);
  });

  it.each(["code", "chat", "motion"] as const)(
    "respects marks on a recently finished %s row",
    (mode) => {
      const done = ended("/s/new.jsonl", "ok");
      const settled = [{ ...done, session: { ...done.session, mode } }];
      const archived = new Set([sessionKey(done.session.sessionPath)]);
      const rows = (showArchived: boolean) => {
        const marks = { ...NO_MARKS, archived, showArchived };
        return mode === "code"
          ? mergeSidebar([p], new Map(), [], "main", marks, [], undefined, settled)[0]!.sessions
          : mergeModeSessions(mode, p.path, [], [], "main", marks, [], settled).map(
              (r) => r.session,
            );
      };
      expect(rows(false)).toEqual([]);
      expect(rows(true)).toMatchObject([{ archived: true, status: "ok" }]);
    },
  );

  it("marks a listed row with how it ended, not its stale unfinished listing", () => {
    const listed: RecentSession = {
      ...session("old", "x"),
      path: "/s/old.jsonl",
      lastRun: "unfinished",
    };
    const [proj] = mergeSidebar(
      [p],
      new Map([[p.path, [listed]]]),
      [],
      "main",
      undefined,
      [],
      undefined,
      [ended("/s/old.jsonl", "ok")],
    );
    expect(proj!.sessions[0]!.status).toBe("ok");
  });

  it("retains a foreground result across a switch and lets a new run take over", async () => {
    const { renderHook } = await import("@testing-library/react");
    const { useSettledSessions } = await import("./useWindowSessions");
    const listed = { ...session("old", "x"), lastRun: "unfinished" as const };
    const report = (status: WindowSession["status"]) =>
      win("main", { cwd: p.path, sessionPath: listed.path, status });
    const { result, rerender, unmount } = renderHook(
      (windows: WindowSession[]) => useSettledSessions([], windows),
      { initialProps: [report("run")] },
    );
    const row = (windows: WindowSession[]) =>
      mergeSidebar(
        [p],
        new Map([[p.path, [listed]]]),
        windows,
        "main",
        NO_MARKS,
        [],
        undefined,
        result.current,
      )[0]!.sessions[0]!;
    rerender([report("ok")]);
    rerender([]);
    expect(row([]).status).toBe("ok");
    expect(row([report("idle")]).status).toBe("ok");
    expect(row([report("ask")]).status).toBe("ask");
    rerender([report("run")]);
    expect(row([report("run")]).status).toBe("run");
    rerender([report("stop")]);
    expect(row([]).status).toBe("stop");
    unmount();
  });

  it("maps each ending to its mark", () => {
    expect(outcomeStatus("completed")).toBe("ok");
    expect(outcomeStatus("unverified")).toBe("ok");
    expect(outcomeStatus("failed")).toBe("bad");
    expect(outcomeStatus("aborted")).toBe("stop");
  });
});

describe("sidebarProjectList", () => {
  const at = (name: string, daysAgo: number): DiscoveredProject => ({
    ...project(name),
    lastActiveMs: NOW - daysAgo * 86_400_000,
  });
  const NOW = Date.UTC(2026, 11, 6);

  it("lists projects worked in this past month, and a pinned one however old", () => {
    const listed = sidebarProjectList(
      [at("fresh", 1), at("stale", 45), at("pinned-old", 90)],
      ["/Users/me/pinned-old"],
      NOW,
    );
    expect(listed.map((p) => p.name)).toEqual(["fresh", "pinned-old"]);
  });

  it("fills the recent few from the month's projects only", () => {
    const month = Array.from({ length: 10 }, (_, i) => at(`p${i}`, i));
    const listed = sidebarProjectList([at("stale", 40), ...month], [], NOW);
    expect(listed).toHaveLength(SIDEBAR_PROJECTS);
    expect(listed[0]?.name).toBe("p0");
  });
});

describe("useModeList", () => {
  const NO_WINDOWS: WindowSession[] = [];
  it("shows a mode's rows at once when switching to it, never its skeleton again", async () => {
    const { renderHook, waitFor } = await import("@testing-library/react");
    const { invoke } = await import("@tauri-apps/api/core");
    const { useModeList } = await import("./useWindowSessions");
    vi.mocked(invoke).mockClear();
    vi.mocked(invoke).mockImplementation(async (cmd: string, args?: unknown) => {
      if (cmd === "sidecar_port") return 1234;
      if (cmd === "app_settings_get") return { projectsRoot: "/projects" };
      if (cmd === "agent_goals") return { goals: [] };
      if (cmd === "agent_background_sessions") return { sessions: [] };
      if (cmd === "agent_sessions") {
        const cwd = JSON.stringify(args);
        return {
          sessions: [
            { ...session("one", "One"), path: `${cwd.includes("Motion") ? "/m" : "/c"}/one.jsonl` },
          ],
        };
      }
      return null;
    });
    const { result, rerender } = renderHook(
      ({ view }: { view: "chat" | "motion" | "goal" }) =>
        useModeList(view, { windows: NO_WINDOWS, background: [], settled: [] }),
      { initialProps: { view: "chat" } },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));
    // The other modes loaded in the background: the first switch to one shows its rows.
    await waitFor(() =>
      expect(vi.mocked(invoke).mock.calls.filter(([c]) => c === "agent_goals")).toHaveLength(1),
    );
    await waitFor(() =>
      expect(vi.mocked(invoke).mock.calls.filter(([c]) => c === "agent_sessions")).toHaveLength(2),
    );
    const reads = () => vi.mocked(invoke).mock.calls.filter(([c]) => c === "agent_sessions");
    expect(reads()[0]?.[1]).not.toEqual(reads()[1]?.[1]);
    rerender({ view: "motion" });
    expect(result.current.loading).toBe(false);
    expect(result.current.rows).toHaveLength(1);
    await waitFor(() => expect(reads()).toHaveLength(3));
    expect(reads()[2]?.[1]).toEqual(reads()[1]?.[1]);
    // And back again: the kept rows, still no skeleton.
    rerender({ view: "chat" });
    expect(result.current.loading).toBe(false);
    expect(result.current.rows).toHaveLength(1);
    await waitFor(() => expect(reads()).toHaveLength(4));
    expect(reads()[3]?.[1]).toEqual(reads()[0]?.[1]);
  });
});

describe("sectioned rows", () => {
  const inSection = (keys: string[]) => ({
    ...NO_MARKS,
    sections: [{ id: "sec-1", name: "Release", keys }],
  });

  it("keeps a sectioned session past the cut, flagged with its section and created time", () => {
    const p = project("app");
    const own = Array.from({ length: SIDEBAR_SESSIONS + 2 }, (_, i) => ({
      ...session("app", `s${i}`),
      createdMs: 1_000 + i,
      lastActiveMs: 5_000 + i,
    }));
    const old = own[own.length - 1]!;
    const merged = mergeSidebar([p], new Map([[p.path, own]]), [], "main", inSection([old.path]));
    const rows = merged[0]?.sessions ?? [];
    expect(rows).toHaveLength(SIDEBAR_SESSIONS + 1);
    expect(rows.find((s) => s.path === old.path)).toMatchObject({
      section: "sec-1",
      createdMs: old.createdMs,
      activeMs: old.lastActiveMs,
    });
    expect(rows[0]?.section).toBeUndefined();
  });

  it("flags sectioned chats and goals too", () => {
    const chat = { ...session("chat", "c1"), createdMs: 42 };
    const chats = mergeModeSessions("chat", "/r", [chat], [], "main", inSection([chat.path]));
    expect(chats[0]?.session).toMatchObject({ section: "sec-1", createdMs: 42 });
    const goal = {
      id: "g",
      name: "g",
      goal: "",
      context: [],
      path: "/g/g",
      createdAt: "2026-01-02T00:00:00.000Z",
      lastActiveMs: 9,
      lastActiveDisplay: "1h",
      latestSessionPath: null,
      status: "idle" as const,
    };
    const goals = mergeGoals([goal], [], "main", inSection(["goal:g"]));
    expect(goals[0]?.session).toMatchObject({
      section: "sec-1",
      activeMs: 9,
      createdMs: Date.parse(goal.createdAt),
    });
  });
});
