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

import { OPEN_DELAY_MS, ProjectStrip, STRIP_MAX, stripProjects } from "./ProjectStrip";
import type { SidebarProject, SidebarSession } from "./useWindowSessions";

const row = (key: string, over: Partial<SidebarSession> = {}): SidebarSession => ({
  key,
  title: key,
  path: `/s/${key}.jsonl`,
  status: "ok",
  windowLabel: null,
  here: false,
  mode: "code",
  when: "5m ago",
  ...over,
});
const project = (name: string, sessions: SidebarSession[] = []): SidebarProject => ({
  name,
  path: `/p/${name}`,
  busy: sessions.some((s) => s.status === "run"),
  sessions,
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const strip = (projects: SidebarProject[]) => {
  const onSession = vi.fn();
  const onProject = vi.fn();
  render(<ProjectStrip projects={projects} onSession={onSession} onProject={onProject} />);
  return { onSession, onProject };
};
const tile = (name: RegExp | string): HTMLElement =>
  within(screen.getByRole("group", { name: "Projects" })).getByRole("button", { name });

describe("ProjectStrip", () => {
  it("shows pinned projects first, up to eight", () => {
    const many = Array.from({ length: 10 }, (_, i) => project(`p${i}`));
    const shown = stripProjects(many, ["/p/p9", "/p/p4"]);
    expect(shown.map((p) => p.name)).toEqual(["p9", "p4", "p0", "p1", "p2", "p3", "p5", "p6"]);
    expect(shown).toHaveLength(STRIP_MAX);
  });

  it("names a project's most urgent held-up session on its tile", () => {
    strip([project("app", [row("a", { status: "ask" })])]);
    expect(tile(/app/).getAttribute("aria-label")).toBe("app. Waiting on your answer");
    expect(tile(/app/).querySelector(".proj-tile-mark")?.getAttribute("data-status")).toBe("ask");
  });

  it("opens a flyout of recent sessions after the pointer rests, and opens one", () => {
    const p = project("app", [row("Fix login", { status: "run" }), row("Docs")]);
    const { onSession, onProject } = strip([p, project("web")]);
    fireEvent.pointerEnter(tile(/app/));
    act(() => vi.advanceTimersByTime(OPEN_DELAY_MS - 1));
    expect(screen.queryByRole("group", { name: "app" })).toBeNull();
    act(() => vi.advanceTimersByTime(1));
    const fly = screen.getByRole("group", { name: "app" });
    expect(tile(/app/).getAttribute("aria-expanded")).toBe("true");
    expect(
      within(fly)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Fix login5m. Working, 5m ago", "Docs5m. Done, 5m ago", "New session here"]);
    // Moving to the next tile swaps at once.
    fireEvent.pointerEnter(tile(/web/));
    expect(screen.getByRole("group", { name: "web" }).textContent).toContain("No sessions yet.");
    fireEvent.pointerEnter(tile(/app/));
    fireEvent.click(within(screen.getByRole("group", { name: "app" })).getByText("Docs"));
    expect(onSession).toHaveBeenCalledWith(p.sessions[1], p);
    expect(screen.queryByRole("group", { name: "app" })).toBeNull();
    fireEvent.click(tile(/app/));
    fireEvent.click(screen.getByRole("button", { name: "New session here" }));
    expect(onProject).toHaveBeenCalledWith(p);
  });

  it("closes a moment after the pointer leaves, unless it reaches the flyout", () => {
    strip([project("app", [row("a")])]);
    fireEvent.pointerEnter(tile(/app/));
    act(() => vi.advanceTimersByTime(OPEN_DELAY_MS));
    fireEvent.pointerLeave(tile(/app/));
    fireEvent.pointerEnter(screen.getByRole("group", { name: "app" }));
    act(() => vi.advanceTimersByTime(500));
    expect(screen.getByRole("group", { name: "app" })).toBeTruthy();
    fireEvent.pointerLeave(screen.getByRole("group", { name: "app" }));
    act(() => vi.advanceTimersByTime(150));
    expect(screen.queryByRole("group", { name: "app" })).toBeNull();
  });

  it("works from the keyboard: Enter goes in, arrows move, Escape comes back", () => {
    strip([project("app", [row("a"), row("b")])]);
    act(() => tile(/app/).focus());
    expect(screen.getByRole("group", { name: "app" })).toBeTruthy();
    // A key press's click (no pointer) moves into the flyout.
    fireEvent.click(tile(/app/), { detail: 0 });
    const fly = screen.getByRole("group", { name: "app" });
    expect(document.activeElement?.textContent).toContain("a");
    fireEvent.keyDown(fly, { key: "ArrowDown" });
    expect(document.activeElement?.textContent).toContain("b");
    fireEvent.keyDown(fly, { key: "Escape" });
    expect(screen.queryByRole("group", { name: "app" })).toBeNull();
    expect(document.activeElement).toBe(tile(/app/));
  });

  it("dismisses the flyout when its project scrolls above the visible strip", () => {
    strip([project("app"), project("web")]);
    const projects = screen.getByRole("group", { name: "Projects" });
    fireEvent.click(tile("app"));
    expect(screen.getByRole("group", { name: "app" })).toBeTruthy();
    vi.spyOn(projects, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 300, 52, 100));
    vi.spyOn(tile("app"), "getBoundingClientRect").mockReturnValue(new DOMRect(8, 260, 36, 36));
    fireEvent.scroll(projects);
    expect(screen.queryByRole("group", { name: "app" })).toBeNull();
  });

  it("closes on a press outside", () => {
    strip([project("app")]);
    fireEvent.click(tile(/app/));
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("group", { name: "app" })).toBeNull();
  });
});
