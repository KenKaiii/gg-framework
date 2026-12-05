// @vitest-environment jsdom
import { cleanup, render, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/plugin-log", () => ({ error: vi.fn(), info: vi.fn() }));

import { SessionSidebar } from "./SessionSidebar";
import type { SidebarProject, SidebarSession } from "./useWindowSessions";

const row = (key: string, over: Partial<SidebarSession> = {}): SidebarSession => ({
  key,
  title: key,
  path: `/s/${key}.jsonl`,
  status: "ok",
  windowLabel: null,
  here: false,
  mode: "code",
  when: "1h ago",
  activeMs: Date.now() - 60 * 60 * 1000,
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
