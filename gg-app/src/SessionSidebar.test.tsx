// @vitest-environment jsdom
import { cleanup, fireEvent, render, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/plugin-log", () => ({ error: vi.fn(), info: vi.fn() }));

import { SessionSidebar, shortWhen } from "./SessionSidebar";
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
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("SessionSidebar Now", () => {
  it("lists a session that needs you in Now, and a read done one under its project", () => {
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
    expect(asking.querySelector(".srow-hint")?.textContent).toBe("beta");
    expect(within(now).queryByText("Ship the docs")).toBeNull();

    const alpha = document.getElementById("side-projects")!.querySelector('[aria-label="alpha"]')!;
    const done = alpha.querySelector<HTMLElement>('.srow[title^="Ship the docs"]')!;
    expect(done.querySelector(".srow-word")?.textContent).toBe("Done");
    expect(done.querySelector(".srow-hint")).toBeNull();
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

describe("SessionSidebar empty Now", () => {
  it("leaves Now out when nothing is live", () => {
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
    expect(document.querySelector('[data-glide="label:Now"]')).toBeNull();
    expect(document.getElementById("side-now")).toBeNull();
  });
});
