// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/plugin-log", () => ({ error: vi.fn(), info: vi.fn() }));
vi.mock("@tauri-apps/api/webviewWindow", () => ({
  getCurrentWebviewWindow: () => ({
    label: "main",
    listen: vi.fn(() => Promise.resolve(() => {})),
  }),
}));

import { SessionSidebar, shortWhen } from "./SessionSidebar";
import { setPinned } from "./session-marks";
import { markRead, markUnread } from "./session-unread";
import { sidebarMemory } from "./sidebar-now";
import { REST_MS } from "./sidebar-steady";
import type { SidebarProject, SidebarSession } from "./useWindowSessions";

const row = (key: string, over: Partial<SidebarSession> = {}): SidebarSession => ({
  key,
  title: key,
  path: `/s/${key}.jsonl`,
  status: "ok",
  windowLabel: null,
  here: false,
  mode: "code",
  when: "3h ago",
  activeMs: Date.now() - 3 * 60 * 60 * 1000,
  ...over,
});

const projects: SidebarProject[] = [
  { name: "alpha", path: "/p/alpha", busy: false, sessions: [row("Ship the docs")] },
  {
    name: "beta",
    path: "/p/beta",
    busy: false,
    sessions: [row("Pick a colour", { status: "ask", windowLabel: "w2" })],
  },
];

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  localStorage.clear();
  sidebarMemory.current = null;
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("SessionSidebar Recents", () => {
  it("matches each recent name to its folder's critter across sessions and branches", () => {
    const working = (key: string) => row(key, { status: "run", branch: key });
    render(
      <SessionSidebar
        projects={[
          { name: "app", path: "/a/app", busy: true, sessions: [working("one"), working("two")] },
          { name: "app", path: "/b/app", busy: true, sessions: [working("three")] },
        ]}
        loading={false}
        onSession={vi.fn()}
        onProject={vi.fn()}
        onAddProject={vi.fn()}
        query=""
        onQuery={vi.fn()}
      />,
    );
    const critterTint = (path: string) => {
      const critter = document.querySelector<HTMLElement>(
        `.proj-row[title="${path}"] .dot-critter`,
      )!;
      return `var(--play-${critter.dataset.tint})`;
    };
    const nameTint = (key: string) =>
      document
        .querySelector<HTMLElement>(`#side-now [data-glide="s:${key}"] .srow-project`)!
        .style.getPropertyValue("--project-tint");
    expect(nameTint("one")).toBe(critterTint("/a/app"));
    expect(nameTint("two")).toBe(critterTint("/a/app"));
    expect(nameTint("three")).toBe(critterTint("/b/app"));
    expect(nameTint("three")).not.toBe(nameTint("one"));
  });

  it("lists a session that needs you in Recents, and a read done one under its project", () => {
    render(
      <SessionSidebar
        projects={projects}
        loading={false}
        onSession={vi.fn()}
        onProject={vi.fn()}
        onAddProject={vi.fn()}
        query=""
        onQuery={vi.fn()}
      />,
    );
    const now = document.getElementById("side-now")!;
    const asking = now.querySelector<HTMLElement>('.srow[title^="Pick a colour"]')!;
    expect(asking.querySelector(".srow-word")?.textContent).toBe("Needs you");
    expect(asking.querySelector(".srow-lead")).toBeNull();
    expect(asking.querySelector(".srow-end .srow-project")?.textContent).toBe("beta");
    expect(asking.textContent).toContain(", in beta");
    expect(asking.title).toBe("Pick a colour\nbeta\nOpen in another window");
    expect(within(now).queryByText("Ship the docs")).toBeNull();

    const alpha = document.getElementById("side-projects")!.querySelector('[aria-label="alpha"]')!;
    const done = alpha.querySelector<HTMLElement>('.srow[title^="Ship the docs"]')!;
    expect(done.querySelector(".srow-word")?.textContent).toBe("Done");
    expect(done.querySelector(".srow-lead")).toBeNull();
  });
});

describe("SessionSidebar row end", () => {
  const sidebar = (sessions: SidebarSession[]) =>
    render(
      <SessionSidebar
        projects={[{ name: "alpha", path: "/p/alpha", busy: false, sessions }]}
        loading={false}
        onSession={vi.fn()}
        onProject={vi.fn()}
        onAddProject={vi.fn()}
        query=""
        onQuery={vi.fn()}
      />,
    );
  const rowOf = (title: string) => document.querySelector<HTMLElement>(`.srow[title^="${title}"]`)!;

  it("shows the mark with its long name while it matters, else how long ago", () => {
    sidebar([
      row("Asking", { status: "ask", when: "2m ago" }),
      row("Plan", { status: "plan" }),
      row("Capped", { status: "limited" }),
      row("Working", { status: "run", when: "now" }),
      row("Seen", { when: "5m ago" }),
      row("Stopped", { status: "stop", when: "just now" }),
    ]);
    const mark = (title: string) => rowOf(title).querySelector(".srow-mark")?.getAttribute("title");
    expect(mark("Asking")).toBe("Waiting on your answer");
    expect(mark("Plan")).toBe("Plan ready to review");
    expect(mark("Capped")).toBe("Hit a usage or rate limit");
    expect(mark("Working")).toBe("Working");
    for (const live of ["Asking", "Plan", "Capped", "Working"])
      expect(rowOf(live).querySelector(".srow-when")).toBeNull();

    const seen = rowOf("Seen");
    expect(seen.querySelector(".g")).toBeNull();
    expect(seen.querySelector(".srow-when")?.textContent).toBe("5m");
    // Screen readers still hear the status and the whole time.
    expect(seen.querySelector(".srow-word")?.textContent).toBe("Done");
    expect(seen.textContent).toContain(", 5m ago");
    expect(rowOf("Stopped").querySelector(".srow-when")?.textContent).toBe("now");
  });

  it("says in a word when it's working or waiting on you, and not when it's done", () => {
    sidebar([
      row("Asking", { status: "ask" }),
      row("Plan", { status: "plan" }),
      row("Capped", { status: "limited" }),
      row("Working", { status: "run" }),
      row("Finished", { status: "ok" }),
    ]);
    const word = (title: string) => rowOf(title).querySelector(".srow-status")?.textContent;
    expect(word("Asking")).toBe("Needs you");
    expect(word("Plan")).toBe("Plan ready");
    expect(word("Capped")).toBe("Hit a limit");
    expect(word("Working")).toBe("Working");
    expect(rowOf("Finished").querySelector(".srow-status")).toBeNull();
    // The sr-only word already reads it out.
    expect(rowOf("Asking").querySelector(".srow-status")?.getAttribute("aria-hidden")).toBe("true");
  });

  it("uses plain Done and Stopped labels, returning to the time once Done is read", () => {
    const done = row("Build", { activeMs: Date.now(), when: "2m ago" });
    markUnread(done.path!);
    try {
      sidebar([done, row("Cancel", { status: "stop", activeMs: Date.now() })]);
      for (const [title, label] of [
        ["Build", "Done"],
        ["Cancel", "Stopped"],
      ] as const) {
        const mark = rowOf(title).querySelector(".srow-mark")!;
        expect(mark.querySelector(".srow-status")?.textContent).toBe(label);
        expect(mark.querySelector(".g")).toBeNull();
        expect(rowOf(title).querySelector(".srow-word")?.textContent).toBe(label);
      }
      act(() => markRead(done.path!));
      expect(rowOf("Build").querySelector(".srow-when")?.textContent).toBe("2m");
      expect(rowOf("Cancel").querySelector(".srow-status")?.textContent).toBe("Stopped");
    } finally {
      act(() => markRead(done.path!));
    }
  });

  it("keeps the recent title separate from the project, branch and status", () => {
    sidebar([
      row("Build", { status: "run", caption: "Checking windows", recordedBranch: "fix/layout" }),
    ]);
    const recent = rowOf("Build");
    expect(recent.querySelector(".t")?.textContent).toBe("Build");
    const footer = recent.querySelector(".srow-end")!;
    expect(footer.querySelector(".srow-project")?.textContent).toBe("alpha");
    expect(footer.querySelector(".srow-branch")?.textContent).toBe("fix/layout");
    expect(footer.querySelector(".srow-status")?.textContent).toBe("Working");
    expect(footer.querySelector(".srow-mark canvas[data-ring]")).not.toBeNull();
    expect(
      screen.getByRole("button", {
        name: /^Build.*in alpha.*Working.*Last recorded branch: fix\/layout$/,
      }),
    ).toBe(recent);
  });

  it("keeps a failed recent labelled after reading it, without replacing its title or mark", () => {
    const failed = row("Deploy", {
      status: "bad",
      activeMs: Date.now(),
      branch: "main",
      recordedBranch: "old",
    });
    markUnread(failed.path!);
    try {
      sidebar([failed]);
      const recent = rowOf("Deploy");
      const title = recent.querySelector(".t")!;
      const mark = recent.querySelector(".srow-mark")!;
      expect(recent.hasAttribute("data-unread")).toBe(true);
      expect(mark.textContent).toBe("Failed");
      act(() => markRead(failed.path!));
      expect(rowOf("Deploy").hasAttribute("data-unread")).toBe(false);
      expect(rowOf("Deploy").querySelector(".t")).toBe(title);
      expect(rowOf("Deploy").querySelector(".srow-mark")).toBe(mark);
      expect(mark.textContent).toBe("Failed");
      expect(recent.querySelector(".srow-branch")?.textContent).toBe("main");
    } finally {
      act(() => markRead(failed.path!));
    }
  });

  it("names a worktree session's branch, and nothing for the project's own", () => {
    sidebar([row("In a worktree", { branch: "fix/checkout" }), row("Here")]);
    const branch = rowOf("In a worktree").querySelector(".srow-branch");
    expect(branch?.textContent).toBe("fix/checkout");
    expect(branch?.getAttribute("title")).toBe("Works in its own worktree on fix/checkout");
    expect(rowOf("In a worktree").textContent).toContain(". On fix/checkout");
    expect(rowOf("Here").querySelector(".srow-branch")).toBeNull();
  });

  it("renames with F2 and deletes with Delete, but not a session still working", () => {
    const onRenameSession = vi.fn();
    const onDeleteSession = vi.fn();
    render(
      <SessionSidebar
        projects={[
          {
            name: "alpha",
            path: "/p/alpha",
            busy: false,
            sessions: [row("Idle one"), row("Busy one", { status: "run", windowLabel: "w2" })],
          },
        ]}
        loading={false}
        onSession={vi.fn()}
        onProject={vi.fn()}
        onAddProject={vi.fn()}
        onRenameSession={onRenameSession}
        onDeleteSession={onDeleteSession}
        query=""
        onQuery={vi.fn()}
      />,
    );
    const idle = rowOf("Idle one");
    expect(idle.getAttribute("aria-keyshortcuts")).toBe("F2 Delete");
    fireEvent.keyDown(idle, { key: "F2" });
    expect(onRenameSession).toHaveBeenCalledWith(expect.objectContaining({ title: "Idle one" }));
    fireEvent.keyDown(idle, { key: "Delete" });
    expect(onDeleteSession).toHaveBeenCalledOnce();
    fireEvent.keyDown(rowOf("Busy one"), { key: "Delete" });
    expect(onDeleteSession).toHaveBeenCalledOnce();
  });

  it("marks the project tile with its most urgent held-up session", () => {
    const { rerender } = sidebar([
      row("Working", { status: "run" }),
      row("Plan", { status: "plan" }),
      row("Capped", { status: "limited" }),
    ]);
    const tileMark = () => document.querySelector(".proj-tile-mark")?.getAttribute("data-status");
    expect(tileMark()).toBe("limited");
    rerender(
      <SessionSidebar
        projects={[
          {
            name: "alpha",
            path: "/p/alpha",
            busy: false,
            sessions: [row("Working", { status: "run" }), row("Done")],
          },
        ]}
        loading={false}
        onSession={vi.fn()}
        onProject={vi.fn()}
        onAddProject={vi.fn()}
        query=""
        onQuery={vi.fn()}
      />,
    );
    expect(tileMark()).toBeUndefined();
  });

  it("shortens the time for its slot", () => {
    expect(shortWhen("5m ago")).toBe("5m");
    expect(shortWhen("3mo ago")).toBe("3mo");
    expect(shortWhen("just now")).toBe("now");
    expect(shortWhen("now")).toBe("now");
    expect(shortWhen("\u2014")).toBe("");
    expect(shortWhen("")).toBe("");
  });
});

describe("SessionSidebar clicking through Recents", () => {
  const names = Array.from({ length: 10 }, (_, i) => `s${i}`);
  const listed = (
    over: Readonly<Record<string, Partial<SidebarSession>>> = {},
  ): SidebarProject[] => [
    {
      name: "alpha",
      path: "/p/alpha",
      busy: false,
      sessions: names.map((n, i) =>
        row(n, { activeMs: Date.now() - (3 + i) * 60 * 60 * 1000, ...over[n] }),
      ),
    },
  ];
  const here = { here: true, windowLabel: "main" };
  const props = {
    loading: false,
    onSession: vi.fn(),
    onProject: vi.fn(),
    onAddProject: vi.fn(),
    query: "",
    onQuery: vi.fn(),
  };
  const recents = (): string[] =>
    [
      ...screen.getByRole("group", { name: "Recents" }).querySelectorAll<HTMLElement>(".srow .t"),
    ].map((el) => el.textContent ?? "");
  const scroller = (): Element => document.querySelector(".side-scroll")!;
  beforeEach(() => names.forEach((n) => markUnread(`/s/${n}.jsonl`)));
  afterEach(() => {
    act(() => names.forEach((n) => markRead(`/s/${n}.jsonl`)));
    vi.useRealTimers();
  });

  it("keeps every row in place as unread sessions are opened one after another", () => {
    const { rerender } = render(<SessionSidebar {...props} projects={listed()} />);
    // Unseen ones never fold away, however many there are.
    expect(recents()).toEqual(names);
    for (const n of ["s2", "s9", "s0"]) {
      rerender(<SessionSidebar {...props} projects={listed({ [n]: here })} />);
      act(() => markRead(`/s/${n}.jsonl`));
      expect(recents()).toEqual(names);
    }
  });

  it("comes back as you left it after Settings or Play took its place", () => {
    const first = render(<SessionSidebar {...props} projects={listed({ s2: here })} />);
    act(() => markRead("/s/s2.jsonl"));
    first.rerender(<SessionSidebar {...props} projects={listed({ s5: here })} />);
    act(() => markRead("/s/s5.jsonl"));
    first.unmount();
    render(<SessionSidebar {...props} projects={listed({ s5: here })} />);
    expect(recents()).toEqual(names);
  });

  it("leaves a project emptying into Recents to the list glide, not a second fold", () => {
    const animate = vi.fn(() => ({ cancel: vi.fn() }) as unknown as Animation);
    Object.defineProperty(HTMLElement.prototype, "animate", { configurable: true, value: animate });
    try {
      const project = listed()[0]!;
      const { rerender } = render(
        <SessionSidebar {...props} projects={[{ ...project, more: true }]} />,
      );
      expect(document.querySelector(".proj-tree .srow-more")?.textContent).toBe("Show more");
      rerender(<SessionSidebar {...props} projects={[project]} />);
      expect(document.querySelector(".proj-tree")).toBeNull();
      expect(document.querySelector('[data-ghost="more:/p/alpha"]')).not.toBeNull();
      rerender(<SessionSidebar {...props} projects={[project]} query="s1" />);
      animate.mockClear();
      rerender(<SessionSidebar {...props} projects={[project]} />);
      expect(animate).not.toHaveBeenCalled();
      expect(document.querySelector("[data-folding]")).toBeNull();
      expect(document.querySelector('[data-ghost^="s:"]')).toBeNull();
    } finally {
      Reflect.deleteProperty(HTMLElement.prototype, "animate");
    }
  });

  it("folds only sessions you've seen behind Show more", () => {
    const now = Date.now();
    const seen = Object.fromEntries(names.map((n, i) => [n, { activeMs: now - i * 60_000 }]));
    act(() => names.slice(0, 9).forEach((n) => markRead(`/s/${n}.jsonl`)));
    render(<SessionSidebar {...props} projects={listed(seen)} />);
    expect(recents()).toEqual([...names.slice(0, 8), "s9", "Show more"]);
  });

  it("holds the rows still while the pointer is among them, then settles", () => {
    vi.useFakeTimers();
    const asking = listed({ s4: { status: "ask" } });
    const { rerender } = render(<SessionSidebar {...props} projects={listed()} />);
    fireEvent.pointerMove(scroller());
    rerender(<SessionSidebar {...props} projects={asking} />);
    expect(recents()).toEqual(names);
    // Its new state shows at once, in place.
    expect(document.querySelector('[data-glide="s:s4"]')?.getAttribute("data-state")).toBe("ask");
    fireEvent.pointerLeave(scroller());
    const settled = ["s4", ...names.filter((n) => n !== "s4")];
    expect(recents()).toEqual(settled);
    // A resting pointer lets go too.
    fireEvent.pointerMove(scroller());
    rerender(<SessionSidebar {...props} projects={listed({ s7: { status: "ask" } })} />);
    expect(recents()).toEqual(settled);
    act(() => void vi.advanceTimersByTime(REST_MS));
    expect(recents()[0]).toBe("s7");
  });

  it("still moves a row you pin while the pointer is there", () => {
    const { rerender } = render(<SessionSidebar {...props} projects={listed({ s1: here })} />);
    act(() => markRead("/s/s1.jsonl"));
    fireEvent.pointerMove(scroller());
    act(() => setPinned("/s/s1.jsonl", true));
    rerender(<SessionSidebar {...props} projects={listed({ s1: { ...here, pinned: true } })} />);
    expect(recents()).toEqual(names.filter((n) => n !== "s1"));
    expect(within(screen.getByRole("group", { name: "Pinned" })).getByText("s1")).toBeTruthy();
    act(() => setPinned("/s/s1.jsonl", false));
  });
});

describe("SessionSidebar empty Recents", () => {
  it("leaves Recents out when nothing is live", () => {
    render(
      <SessionSidebar
        projects={[projects[0]!]}
        loading={false}
        onSession={vi.fn()}
        onProject={vi.fn()}
        onAddProject={vi.fn()}
        query=""
        onQuery={vi.fn()}
      />,
    );
    expect(document.querySelector('[data-glide="label:Recents"]')).toBeNull();
    expect(document.getElementById("side-now")).toBeNull();
  });
});

describe("SessionSidebar top rows", () => {
  it("heads the list with New and Search, each with its shortcut", () => {
    const onNew = vi.fn();
    const { rerender } = render(
      <SessionSidebar
        projects={projects}
        loading={false}
        onSession={vi.fn()}
        onProject={vi.fn()}
        onAddProject={vi.fn()}
        query=""
        onQuery={vi.fn()}
        onNew={onNew}
        newLabel="New chat"
        newCurrent
      />,
    );
    const top = document.querySelector<HTMLElement>(".side-top")!;
    const fresh = within(top).getByRole("button", { name: "New chat" });
    expect(fresh.getAttribute("aria-current")).toBe("true");
    expect(fresh.getAttribute("aria-keyshortcuts")).toMatch(/^(Meta|Control)\+N$/);
    fireEvent.click(fresh);
    expect(onNew).toHaveBeenCalledOnce();
    const search = within(top).getByRole("searchbox", { name: "Search sessions" });
    expect(search.getAttribute("aria-keyshortcuts")).toMatch(/^(Meta|Control)\+K$/);
    expect(top.querySelector(".side-search .side-key")?.textContent).toMatch(/K$/);
    // Typing hides the hint, so it never sits over the query.
    rerender(
      <SessionSidebar
        projects={projects}
        loading={false}
        onSession={vi.fn()}
        onProject={vi.fn()}
        onAddProject={vi.fn()}
        query="col"
        onQuery={vi.fn()}
        onNew={onNew}
      />,
    );
    expect(document.querySelector(".side-search .side-key")).toBeNull();
  });

  it("leaves New out when not given one", () => {
    render(
      <SessionSidebar
        projects={projects}
        loading={false}
        onSession={vi.fn()}
        onProject={vi.fn()}
        onAddProject={vi.fn()}
        query=""
        onQuery={vi.fn()}
      />,
    );
    expect(document.querySelector(".side-new")).toBeNull();
  });
});

describe("SessionSidebar view, sort and sections", () => {
  const store = () => import("./session-marks");
  afterEach(async () => {
    cleanup();
    const marks = await store();
    for (const s of marks.sessionMarks().sections) marks.deleteSection(s.id);
    marks.setSidebarLayout({ group: "project", sort: "active" });
  });
  const old = Date.now() - 3 * 60 * 60 * 1000;
  const twoProjects: SidebarProject[] = [
    {
      name: "alpha",
      path: "/p/alpha",
      busy: false,
      sessions: [
        row("Alpha new", { activeMs: old, createdMs: 30 }),
        row("Alpha old", { activeMs: old - 1000, createdMs: 10 }),
      ],
    },
    {
      name: "beta",
      path: "/p/beta",
      busy: false,
      sessions: [row("Beta mid", { activeMs: old - 500, createdMs: 20 })],
    },
  ];
  const sidebar = (projects: SidebarProject[] = twoProjects) =>
    render(
      <SessionSidebar
        projects={projects}
        loading={false}
        onSession={vi.fn()}
        onProject={vi.fn()}
        onAddProject={vi.fn()}
        query=""
        onQuery={vi.fn()}
      />,
    );
  const titles = (el: HTMLElement): string[] =>
    [...el.querySelectorAll<HTMLElement>(".srow:not(.srow-more)")].map(
      (r) => r.title.split("\n")[0]!,
    );
  const pick = (name: string): void => {
    fireEvent.click(screen.getByRole("button", { name: "View options" }));
    fireEvent.click(screen.getByRole("menuitemradio", { name: name }));
  };

  it("lays every project's sessions out as One list, each led by its project", () => {
    sidebar();
    expect(
      screen.getByRole("button", { name: "View options" }).closest(".side-label")?.textContent,
    ).toContain("Projects");
    pick("One list");
    const list = document.getElementById("side-sessions")!;
    expect(titles(list)).toEqual(["Alpha new", "Beta mid", "Alpha old"]);
    expect(list.querySelectorAll(".srow-lead")).toHaveLength(3);
    expect(document.getElementById("side-projects")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "View options" }));
    expect(
      screen.getByRole("menuitemradio", { name: "One list" }).getAttribute("aria-checked"),
    ).toBe("true");
  });

  it("sorts by when sessions were started", () => {
    sidebar();
    pick("Sort by created");
    const alpha = document
      .getElementById("side-projects")!
      .querySelector<HTMLElement>('[aria-label="alpha"]')!;
    expect(titles(alpha)).toEqual(["Alpha new", "Alpha old"]);
    pick("One list");
    expect(titles(document.getElementById("side-sessions")!)).toEqual([
      "Alpha new",
      "Beta mid",
      "Alpha old",
    ]);
  });

  it("lists a section's sessions under its own label, and renames and deletes it", async () => {
    const marks = await store();
    const { rerender } = sidebar();
    let id = "";
    act(() => {
      id = marks.createSection("Release", ["/s/Alpha old.jsonl"]);
    });
    const withSection = twoProjects.map((p) => ({
      ...p,
      sessions: p.sessions.map((s) => (s.key === "Alpha old" ? { ...s, section: id } : s)),
    }));
    rerender(
      <SessionSidebar
        projects={withSection}
        loading={false}
        onSession={vi.fn()}
        onProject={vi.fn()}
        onAddProject={vi.fn()}
        query=""
        onQuery={vi.fn()}
      />,
    );
    const group = screen.getByRole("group", { name: "Release" });
    expect(titles(group)).toEqual(["Alpha old"]);
    // Away from its project, its critter leads the row.
    expect(group.querySelector(".srow-lead")).not.toBeNull();
    const alpha = document
      .getElementById("side-projects")!
      .querySelector<HTMLElement>('[aria-label="alpha"]')!;
    expect(titles(alpha)).toEqual(["Alpha new"]);

    fireEvent.click(screen.getByRole("button", { name: "More for Release" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Rename…" }));
    const field = screen.getByLabelText(/^Name/);
    fireEvent.change(field, { target: { value: "Shipping" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Rename" })));
    expect(marks.sessionMarks().sections[0]?.name).toBe("Shipping");

    fireEvent.click(screen.getByRole("button", { name: "More for Shipping" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete section" }));
    expect(marks.sessionMarks().sections).toEqual([]);
  });

  it("moves a session into a section from its menu, and makes a new one", async () => {
    const marks = await store();
    sidebar();
    const alpha = document.getElementById("side-projects")!;
    const target = alpha.querySelector<HTMLElement>('.srow[title^="Alpha old"]')!;
    fireEvent.contextMenu(target);
    fireEvent.click(screen.getByRole("menuitem", { name: "New section…" }));
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: "Later" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Create" })));
    const [later] = marks.sessionMarks().sections;
    expect(later).toMatchObject({ name: "Later", keys: ["/s/Alpha old.jsonl"] });
    fireEvent.contextMenu(alpha.querySelector<HTMLElement>('.srow[title^="Alpha new"]')!);
    fireEvent.click(screen.getByRole("menuitem", { name: "Move to Later" }));
    expect(marks.sessionMarks().sections[0]?.keys).toEqual([
      "/s/Alpha old.jsonl",
      "/s/Alpha new.jsonl",
    ]);
  });

  it("shows a fresh empty section, made from the View menu", async () => {
    sidebar();
    fireEvent.click(screen.getByRole("button", { name: "View options" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "New section…" }));
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: "Ideas" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Create" })));
    const group = screen.getByRole("group", { name: "Ideas" });
    expect(group.textContent).toContain("Move sessions here from their menu.");
    // It is now the first label, so it carries the View key.
    expect(
      screen.getByRole("button", { name: "View options" }).closest(".side-label")?.textContent,
    ).toContain("Ideas");
  });

  it("gives Chat's list sections too", async () => {
    const marks = await store();
    let id = "";
    act(() => {
      id = marks.createSection("Research", ["/s/c1.jsonl"]);
    });
    const p: SidebarProject = { name: "Chats", path: "/c", busy: false, sessions: [] };
    render(
      <SessionSidebar
        view="chat"
        projects={[]}
        modeList={{
          rows: [
            { session: row("c1", { mode: "chat", section: id }), project: p },
            { session: row("c2", { mode: "chat" }), project: p },
          ],
          loading: false,
          error: null,
        }}
        loading={false}
        onSession={vi.fn()}
        onProject={vi.fn()}
        onAddProject={vi.fn()}
        query=""
        onQuery={vi.fn()}
      />,
    );
    expect(titles(screen.getByRole("group", { name: "Research" }))).toEqual(["c1"]);
    expect(titles(screen.getByRole("group", { name: "Chats" }))).toEqual(["c2"]);
    fireEvent.click(screen.getByRole("button", { name: "View options" }));
    // Chat's list isn't grouped by project.
    expect(screen.queryByRole("menuitemradio", { name: "One list" })).toBeNull();
  });
});

describe("SessionSidebar multi-select", () => {
  afterEach(async () => {
    cleanup();
    const marks = await import("./session-marks");
    for (const k of marks.sessionMarks().pinned) marks.setPinned(k, false);
    for (const k of marks.sessionMarks().archived) marks.setArchived(k, false);
  });
  const three: SidebarProject[] = [
    {
      name: "alpha",
      path: "/p/alpha",
      busy: false,
      sessions: [row("One"), row("Two"), row("Three")],
    },
  ];
  const setup = (over: Partial<React.ComponentProps<typeof SessionSidebar>> = {}) => {
    const props = {
      projects: three,
      loading: false,
      onSession: vi.fn(),
      onProject: vi.fn(),
      onAddProject: vi.fn(),
      onDeleteSessions: vi.fn(),
      query: "",
      onQuery: vi.fn(),
      ...over,
    };
    render(<SessionSidebar {...props} />);
    return props;
  };
  const rowOf = (title: string): HTMLElement =>
    document.querySelector<HTMLElement>(`.srow[title^="${title}"]`)!;
  const markedTitles = (): string[] =>
    [...document.querySelectorAll<HTMLElement>(".srow[data-marked]")].map(
      (r) => r.title.split("\n")[0]!,
    );
  // jsdom isn't macOS here, so Ctrl toggles.
  const toggle = { ctrlKey: true };

  it("toggles rows with Ctrl-click and extends with Shift-click, without opening them", () => {
    const p = setup();
    fireEvent.click(rowOf("One"), toggle);
    expect(markedTitles()).toEqual(["One"]);
    expect(rowOf("One").textContent).toContain("Selected");
    fireEvent.click(rowOf("Three"), { shiftKey: true });
    expect(markedTitles()).toEqual(["One", "Two", "Three"]);
    fireEvent.click(rowOf("Two"), toggle);
    expect(markedTitles()).toEqual(["One", "Three"]);
    expect(p.onSession).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toBe("2 selected");
  });

  it("clears with a plain click (which opens), Escape or the bar's Clear", () => {
    const p = setup();
    fireEvent.click(rowOf("One"), toggle);
    fireEvent.keyDown(rowOf("One"), { key: "Escape" });
    expect(markedTitles()).toEqual([]);
    fireEvent.click(rowOf("Two"), toggle);
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(markedTitles()).toEqual([]);
    fireEvent.click(rowOf("Two"), toggle);
    fireEvent.click(rowOf("Three"));
    expect(markedTitles()).toEqual([]);
    expect(p.onSession).toHaveBeenCalledTimes(1);
  });

  it("acts on every selected row from a selected row's menu", async () => {
    const marks = await import("./session-marks");
    const p = setup();
    fireEvent.click(rowOf("One"), toggle);
    fireEvent.click(rowOf("Three"), toggle);
    fireEvent.contextMenu(rowOf("Three"));
    expect(screen.getByRole("menu", { name: "2 selected" })).toBeTruthy();
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete 2…" }));
    expect(p.onDeleteSessions).toHaveBeenCalledWith([
      expect.objectContaining({ key: "One" }),
      expect.objectContaining({ key: "Three" }),
    ]);
    fireEvent.contextMenu(rowOf("One"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Pin" }));
    expect([...marks.sessionMarks().pinned].sort()).toEqual(["/s/One.jsonl", "/s/Three.jsonl"]);
    expect(markedTitles()).toEqual([]);
  });

  it("deletes the selection with the Delete key", () => {
    const p = setup();
    fireEvent.click(rowOf("One"), toggle);
    fireEvent.click(rowOf("Two"), toggle);
    fireEvent.keyDown(rowOf("Two"), { key: "Delete" });
    expect(p.onDeleteSessions).toHaveBeenCalledTimes(1);
    expect((p.onDeleteSessions as ReturnType<typeof vi.fn>).mock.calls[0]![0]).toHaveLength(2);
  });
});

describe("SessionSidebar section order", () => {
  const headings = (): string[] =>
    [...document.querySelectorAll<HTMLElement>(".side-scroll > .side-block .side-fold")].map(
      (b) => b.firstElementChild!.textContent!,
    );
  const base = {
    loading: false,
    onSession: vi.fn(),
    onProject: vi.fn(),
    onAddProject: vi.fn(),
    onQuery: vi.fn(),
  };

  it("moves Code's sections by their headings, and keeps the order", () => {
    const { unmount } = render(<SessionSidebar {...base} projects={projects} query="" />);
    expect(headings()).toEqual(["Recents", "Projects"]);
    const now = screen.getByRole("button", { name: /^Recents/ });
    expect(now.getAttribute("aria-keyshortcuts")).toBe("Alt+ArrowUp Alt+ArrowDown");
    fireEvent.keyDown(now, { key: "ArrowDown", altKey: true });
    expect(headings()).toEqual(["Projects", "Recents"]);
    // The View key rides on whichever heading is now first.
    expect(document.querySelector(".side-block:first-child .side-view-key")).toBeTruthy();
    unmount();
    render(<SessionSidebar {...base} projects={projects} query="" />);
    expect(headings()).toEqual(["Projects", "Recents"]);
  });

  it("moves a project within Projects, and keeps your order", () => {
    const listed = (): string[] =>
      [...document.querySelectorAll<HTMLElement>("#side-projects > .proj")].map((p) =>
        p.getAttribute("aria-label")!,
      );
    const { unmount } = render(<SessionSidebar {...base} projects={projects} query="" />);
    expect(listed()).toEqual(["alpha", "beta"]);
    const alpha = screen.getByRole("button", { name: /^alpha/ });
    expect(alpha.getAttribute("aria-keyshortcuts")).toBe("Alt+ArrowUp Alt+ArrowDown");
    fireEvent.keyDown(alpha, { key: "ArrowDown", altKey: true });
    expect(listed()).toEqual(["beta", "alpha"]);
    unmount();
    render(<SessionSidebar {...base} projects={projects} query="" />);
    expect(listed()).toEqual(["beta", "alpha"]);
    // Its menu moves it too.
    fireEvent.contextMenu(screen.getByRole("button", { name: /^alpha/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: /^Move up/ }));
    expect(listed()).toEqual(["alpha", "beta"]);
  });

  it("offers a project instead of an empty Home list, but not during search", () => {
    const props = { ...base, projects: [], home: [], onAddProject: vi.fn() };
    const { rerender } = render(<SessionSidebar {...props} query="" />);
    expect(screen.queryByText("No sessions yet.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open a project" }));
    expect(props.onAddProject).toHaveBeenCalledTimes(1);
    rerender(<SessionSidebar {...props} query="missing" />);
    expect(screen.getByText("Nothing matches.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Open a project" })).toBeNull();
  });

  it("moves Home's modes, flat like Recents's rows, but not while searching", () => {
    const group = (mode: "play" | "chat", label: string, title: string) => ({
      mode,
      label,
      rows: [{ session: row(title), project: projects[0]!, channel: null }],
    });
    const home = [group("play", "Play", "Room"), group("chat", "Chat", "Talk")];
    const { rerender } = render(<SessionSidebar {...base} projects={[]} home={home} query="" />);
    expect(screen.getByRole("group", { name: "Chat" }).classList.contains("home-rows")).toBe(true);
    fireEvent.keyDown(screen.getByRole("button", { name: /^Play/ }), {
      key: "ArrowDown",
      altKey: true,
    });
    expect(headings()).toEqual(["Chat", "Play"]);
    rerender(<SessionSidebar {...base} projects={[]} home={home} query="ta" />);
    const chat = screen.getByRole("button", { name: /^Chat/ });
    expect(chat.hasAttribute("aria-keyshortcuts")).toBe(false);
    fireEvent.keyDown(chat, { key: "ArrowDown", altKey: true });
    expect(headings()).toEqual(["Chat", "Play"]);
  });
});

it("keeps activity in the tooltip instead of adding a third line to a recent", () => {
  const renderRow = (status: SidebarSession["status"]) => (
    <SessionSidebar
      projects={[
        {
          ...projects[0]!,
          sessions: [row("Layout", { status, caption: "Testing narrow windows" })],
        },
      ]}
      loading={false}
      onSession={vi.fn()}
      onProject={vi.fn()}
      onAddProject={vi.fn()}
      query=""
      onQuery={vi.fn()}
    />
  );
  const view = render(renderRow("run"));
  expect(screen.queryByText("Testing narrow windows")).toBeNull();
  expect(document.querySelector<HTMLButtonElement>("#side-now .srow")?.title).toContain(
    "Testing narrow windows",
  );
  view.rerender(renderRow("ok"));
  expect(document.querySelector('.srow[data-state="ok"] .srow-caption')).toBeNull();
});
