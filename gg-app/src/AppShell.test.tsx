// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/plugin-log", () => ({ error: vi.fn(), info: vi.fn() }));
vi.mock("@tauri-apps/api/webviewWindow", () => ({
  getCurrentWebviewWindow: () => ({
    label: "main",
    listen: vi.fn(() => Promise.resolve(() => {})),
  }),
}));

import { AppShell, asideWidthFor, type AppShellProps } from "./AppShell";
import { NEW_LABEL } from "./IconRail";
import { shellLayoutFor, usePeekOpen, useShell } from "./useShell";
import type { SidebarProject } from "./useWindowSessions";
import { setPinned, setProjectPinned } from "./session-marks";

const project: SidebarProject = {
  name: "aurora-store",
  path: "/Users/me/aurora-store",
  busy: true,
  sessions: [
    {
      key: "a",
      title: "Checkout screens",
      path: "/s/a.jsonl",
      status: "run",
      windowLabel: "project-2",
      here: false,
      mode: "code",
      when: "now",
    },
    {
      key: "b",
      title: "Pricing table",
      path: "/s/b.jsonl",
      status: "ok",
      windowLabel: null,
      here: false,
      mode: "code",
      when: "1h",
    },
  ],
};

function props(over: Partial<AppShellProps> = {}): AppShellProps {
  return {
    layout: "open",
    peek: false,
    onToggleSidebar: vi.fn(),
    onClosePeek: vi.fn(),
    rail: {
      current: "new",
      onNewSession: vi.fn(),
      onMode: vi.fn(),
      onHome: vi.fn(),
      onSettings: vi.fn(),
    },
    sidebar: {
      projects: [project],
      loading: false,
      onSession: vi.fn(),
      onProject: vi.fn(),
      onAddProject: vi.fn(),
      query: "",
      onQuery: vi.fn(),
    },
    title: <span>New session</span>,
    mainLabel: "New session",
    children: <p>panel</p>,
    ...over,
  };
}

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("shellLayoutFor", () => {
  it("folds the sidebar under 1000px and the rail under 640px", () => {
    expect(shellLayoutFor(1280, false)).toBe("open");
    expect(shellLayoutFor(1280, true)).toBe("rail");
    expect(shellLayoutFor(999, false)).toBe("rail");
    expect(shellLayoutFor(639, false)).toBe("solo");
    expect(shellLayoutFor(480, true)).toBe("solo");
  });
});

describe("AppShell", () => {
  it("shows the rail, the session list with live status, and the panel's title when open", () => {
    render(<AppShell {...props()} />);
    expect(screen.getByRole("navigation", { name: "Sections" })).toBeTruthy();
    expect(screen.getByRole("navigation", { name: "Sessions" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "New session" }).textContent).toContain("panel");
    const live = screen.getByRole("button", { name: /Checkout screens/ });
    expect(live.getAttribute("data-state")).toBe("run");
    expect(live.textContent).toContain("Open in another window");
    // The compose key marks Code’s start page without duplicating New in the list.
    const fresh = screen.getAllByRole("button", { name: "New session", current: true });
    expect(fresh).toHaveLength(1);
    expect(fresh[0]?.closest(".lstrip")).not.toBeNull();
    expect(fresh[0]?.querySelector('[data-icon="compose"]')).toBeTruthy();
  });

  // Regression: the hidden sidebar's rail listed every project, and the sidebar
  // brought a second rail of its own whose icons sat lower.
  it("moves the title into a full-width row and keeps the same rail when hidden", () => {
    const { rerender } = render(<AppShell {...props({ layout: "rail" })} />);
    expect(screen.queryByRole("navigation", { name: "Sessions" })).toBeNull();
    expect(screen.queryByRole("button", { name: "aurora-store, working" })).toBeNull();
    const rail = screen.getByRole("navigation", { name: "Sections" });
    rerender(<AppShell {...props({ layout: "rail", peek: true })} />);
    // Out from behind the one rail: the list only, no second rail.
    expect(screen.getAllByRole("navigation", { name: "Sections" })).toEqual([rail]);
    expect(document.querySelector(".peek .rail")).toBeNull();
    expect(document.querySelector(".peek-clip")?.hasAttribute("data-rail")).toBe(true);
    expect(document.querySelector(".wtop .wtitle")?.textContent).toBe("New session");
  });

  it("lets the title row's key area move the window, in either layout", () => {
    const trail = <button type="button">Commit</button>;
    const { rerender } = render(<AppShell {...props({ layout: "rail", trail })} />);
    expect(document.querySelector(".wtrail")?.hasAttribute("data-tauri-drag-region")).toBe(true);
    rerender(<AppShell {...props({ layout: "open", trail })} />);
    expect(document.querySelector(".head-trail")?.hasAttribute("data-tauri-drag-region")).toBe(
      true,
    );
  });

  it("drops the rail in a narrow window and opens the sidebar over the panel on demand", () => {
    const { rerender } = render(<AppShell {...props({ layout: "solo" })} />);
    expect(screen.queryByRole("navigation", { name: "Sections" })).toBeNull();
    // Mounted but closed (slid out, hidden, inert) until it's asked for.
    expect(screen.queryByRole("navigation", { name: "Sessions" })).toBeNull();
    const peek = document.querySelector(".peek");
    expect(peek?.hasAttribute("data-open")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: /Show sidebar/ }));
    rerender(<AppShell {...props({ layout: "solo", peek: true })} />);
    expect(screen.getByRole("navigation", { name: "Sessions" })).toBeTruthy();
    // The same element slides in: nothing is built at click time.
    expect(document.querySelector(".peek")).toBe(peek);
    expect(peek?.hasAttribute("data-open")).toBe(true);
  });

  it("keeps the panel's contents mounted when the layout changes (no rebuild on resize)", () => {
    const { rerender } = render(
      <AppShell {...props({ children: <textarea aria-label="Draft" /> })} />,
    );
    const draft = screen.getByRole("textbox", { name: "Draft" });
    for (const layout of ["rail", "solo", "open"] as const) {
      rerender(<AppShell {...props({ layout, children: <textarea aria-label="Draft" /> })} />);
      expect(screen.getByRole("textbox", { name: "Draft" })).toBe(draft);
    }
  });

  it("sends session clicks to the shell, and mode clicks from the rail", () => {
    const p = props();
    render(<AppShell {...p} />);
    fireEvent.click(screen.getByRole("button", { name: /Pricing table/ }));
    expect(p.sidebar.onSession).toHaveBeenCalledWith(project.sessions[1], project);
    const chat = screen.getByRole("button", { name: "Chat" });
    expect(chat.closest(".rail")).not.toBeNull();
    fireEvent.click(chat);
    expect(p.rail.onMode).toHaveBeenCalledWith("chat");
    // The modes live in the rail only, not under New session.
    expect(screen.getAllByRole("button", { name: "Chat" })).toHaveLength(1);
  });

  it("folds a project's sessions when its row is clicked, and remembers it", () => {
    localStorage.clear();
    const p = props();
    const { unmount } = render(<AppShell {...p} />);
    const row = screen.getByRole("button", { name: "aurora-store" });
    expect(row.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(row);
    expect(row.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("button", { name: /Pricing table/ })).toBeNull();
    expect(p.sidebar.onProject).not.toHaveBeenCalled();
    unmount();
    render(<AppShell {...p} />);
    fireEvent.click(screen.getByRole("button", { name: "aurora-store" }));
    expect(screen.getByRole("button", { name: /Pricing table/ })).toBeTruthy();
    // A new session there is the + beside the name.
    fireEvent.click(screen.getByRole("button", { name: "New session in aurora-store" }));
    expect(p.sidebar.onProject).toHaveBeenCalledWith(project);
    localStorage.clear();
  });

  it("folds the whole Projects list from its heading, and remembers it", () => {
    localStorage.clear();
    const p = props();
    const { unmount } = render(<AppShell {...p} />);
    const heading = screen.getByRole("button", { name: "Projects" });
    expect(heading.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(heading);
    expect(heading.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("button", { name: "aurora-store" })).toBeNull();
    // Opening a project still works while the list is shut.
    fireEvent.click(screen.getByRole("button", { name: "Open a project" }));
    expect(p.sidebar.onAddProject).toHaveBeenCalled();
    unmount();
    render(<AppShell {...p} />);
    expect(screen.queryByRole("button", { name: "aurora-store" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Projects" }));
    expect(screen.getByRole("button", { name: "aurora-store" })).toBeTruthy();
    localStorage.clear();
  });

  it("pins a project from its … key into Pinned, above the other projects", () => {
    localStorage.clear();
    const other: SidebarProject = {
      name: "zephyr",
      path: "/Users/me/zephyr",
      busy: false,
      sessions: [],
    };
    const p = props();
    render(<AppShell {...p} sidebar={{ ...p.sidebar, projects: [project, other] }} />);
    expect(screen.queryByRole("button", { name: "Pinned" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "More for zephyr" }), {
      clientX: 40,
      clientY: 40,
    });
    fireEvent.click(screen.getByRole("menuitem", { name: /^Pin/ }));
    const pinned = document.getElementById("side-pinned");
    const rest = document.getElementById("side-projects");
    expect(pinned?.textContent).toContain("zephyr");
    expect(rest?.textContent).not.toContain("zephyr");
    expect(rest?.textContent).toContain("aurora-store");
    expect(JSON.parse(localStorage.getItem("gg-sidebar-pinned-projects") ?? "[]")).toEqual([
      other.path,
    ]);
    // Pinned folds on its own, like Projects.
    fireEvent.click(screen.getByRole("button", { name: "Pinned" }));
    expect(document.getElementById("side-pinned")).toBeNull();
    expect(screen.getByRole("button", { name: "aurora-store" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Pinned" }));
    fireEvent.contextMenu(screen.getByRole("button", { name: "zephyr" }), {
      clientX: 40,
      clientY: 40,
    });
    fireEvent.click(screen.getByRole("menuitem", { name: /^Unpin/ }));
    expect(screen.queryByRole("button", { name: "Pinned" })).toBeNull();
    localStorage.clear();
  });

  it("names the sidebar after the mode it shows", () => {
    const p = props();
    const { rerender } = render(<AppShell {...p} />);
    expect(screen.getByText("GG Coder")).toBeTruthy();
    for (const [view, name] of [
      ["chat", "GG Chat"],
      ["goal", "GG Goals"],
      ["motion", "GG Motion"],
    ] as const) {
      rerender(
        <AppShell
          {...p}
          sidebar={{ ...p.sidebar, view, modeList: { rows: [], loading: false, error: null } }}
        />,
      );
      expect(screen.getByText(name)).toBeTruthy();
    }
    // Play brings its own team list in place of the sessions.
    rerender(<AppShell {...p} list={<nav aria-label="Play" />} />);
    expect(screen.getByText("GG Play")).toBeTruthy();
  });

  it("keeps the mode name available to screen readers after the sidebar toggle in every layout", () => {
    const brandAfterToggle = (): void => {
      const brand = document.querySelector(".brand");
      expect(brand?.querySelector(".app-brand")).toBeTruthy();
      expect(brand?.classList.contains("sr-only")).toBe(true);
      expect(brand?.previousElementSibling?.getAttribute("aria-label")).toMatch(/sidebar \(⌘B\)$/);
      expect(document.querySelectorAll(".app-brand")).toHaveLength(1);
      expect(document.querySelector(".shead .app-brand")).toBeNull();
    };
    const p = props();
    const { rerender } = render(<AppShell {...p} />);
    expect(document.querySelector(".lstrip .app-brand")).toBeTruthy();
    brandAfterToggle();
    for (const [layout, peek] of [
      ["rail", false],
      ["rail", true],
      ["solo", false],
      ["solo", true],
    ] as const) {
      rerender(<AppShell {...p} layout={layout} peek={peek} />);
      expect(document.querySelector(".wtop .app-brand")).toBeTruthy();
      brandAfterToggle();
    }
    // A screen with its own list (Settings) has no toggle, so no name beside one.
    rerender(<AppShell {...p} side={<nav aria-label="Settings" />} />);
    expect(document.querySelector(".app-brand")).toBeNull();
  });

  it("focuses session search from the header and clears and dismisses it with Escape", () => {
    const onQuery = vi.fn();
    const p = props();
    const { rerender } = render(
      <AppShell {...p} sidebar={{ ...p.sidebar, query: "pri", onQuery }} />,
    );
    const box = screen.getByRole("searchbox", { name: "Search sessions" });
    fireEvent.click(screen.getByRole("button", { name: "Search sessions" }));
    expect(document.activeElement).toBe(box);
    fireEvent.change(box, { target: { value: "pricing" } });
    expect(onQuery).toHaveBeenCalledWith("pricing");
    fireEvent.keyDown(box, { key: "Escape" });
    expect(onQuery).toHaveBeenCalledWith("");
    rerender(<AppShell {...p} sidebar={{ ...p.sidebar, query: "", onQuery }} />);
    box.focus();
    fireEvent.keyDown(box, { key: "Escape" });
    expect(document.activeElement).not.toBe(box);
  });

  it("toggles Search without reopening on the button press, even with a filter", () => {
    const p = props();
    const { rerender } = render(<AppShell {...p} />);
    const key = screen.getByRole("button", { name: "Search sessions" });
    expect(key.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("searchbox")).toBeNull();
    fireEvent.click(key);
    const field = screen.getByRole("searchbox");
    expect(document.activeElement).toBe(field);
    expect(key.getAttribute("aria-expanded")).toBe("true");
    expect(fireEvent.mouseDown(key)).toBe(false);
    fireEvent.click(key);
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(document.activeElement).toBe(key);
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    expect(document.activeElement).toBe(field);
    rerender(<AppShell {...p} sidebar={{ ...p.sidebar, query: "pricing" }} />);
    fireEvent.click(key);
    expect(p.sidebar.onQuery).toHaveBeenCalledWith("");
    rerender(<AppShell {...p} />);
    expect(screen.queryByRole("searchbox")).toBeNull();
  });

  it("keeps the row under the pointer until an outside click dismisses empty Search", () => {
    const p = props();
    render(<AppShell {...p} />);
    const key = screen.getByRole("button", { name: "Search sessions" });
    fireEvent.click(key);
    const row = screen.getByRole("button", { name: /Pricing table/ });
    fireEvent.mouseDown(row);
    fireEvent.blur(screen.getByRole("searchbox"), { relatedTarget: row });
    expect(key.getAttribute("aria-expanded")).toBe("true");
    fireEvent.mouseUp(row);
    fireEvent.click(row);
    expect(p.sidebar.onSession).toHaveBeenCalledOnce();
    expect(key.getAttribute("aria-expanded")).toBe("false");
  });

  it("lists the picked mode's own rows instead of the projects", () => {
    const chat = {
      ...project.sessions[0]!,
      key: "c1",
      title: "Plan the launch",
      mode: "chat" as const,
    };
    const chats = { name: "Chats", path: "/c", sessions: [chat], busy: false };
    const p = props();
    render(
      <AppShell
        {...p}
        sidebar={{
          ...p.sidebar,
          view: "chat",
          modeList: { rows: [{ session: chat, project: chats }], loading: false, error: null },
        }}
      />,
    );
    expect(screen.getByText("Chats")).toBeTruthy();
    expect(screen.queryByText("Projects")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Plan the launch/ }));
    expect(p.sidebar.onSession).toHaveBeenCalledWith(chat, chats);
  });

  it("lists pinned chats in Pinned at the top, not just first among the chats", () => {
    const row = (key: string, title: string, pinned = false) => ({
      ...project.sessions[1]!,
      key,
      title,
      path: `/c/${key}.jsonl`,
      mode: "chat" as const,
      ...(pinned ? { pinned: true } : {}),
    });
    const chats = { name: "Chats", path: "/c", sessions: [], busy: false };
    const p = props();
    render(
      <AppShell
        {...p}
        sidebar={{
          ...p.sidebar,
          view: "chat",
          modeList: {
            rows: [row("c1", "Plan the launch", true), row("c2", "Name ideas")].map((session) => ({
              session,
              project: chats,
            })),
            loading: false,
            error: null,
          },
        }}
      />,
    );
    expect(document.getElementById("side-pinned")?.textContent).toContain("Plan the launch");
    const list = document.getElementById("side-mode-rows");
    expect(list?.textContent).toContain("Name ideas");
    expect(list?.textContent).not.toContain("Plan the launch");
    // The list folds on its own heading, like Projects.
    fireEvent.click(screen.getByRole("button", { name: "Chats" }));
    expect(document.getElementById("side-mode-rows")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Chats" }));
    localStorage.clear();
  });

  it("reorders Pinned from the menu and with Alt+Up/Down", () => {
    localStorage.clear();
    const two: SidebarProject = {
      name: "zephyr",
      path: "/Users/me/zephyr",
      busy: false,
      sessions: [],
    };
    setProjectPinned(project.path, true);
    setProjectPinned(two.path, true);
    const row = (key: string, title: string) => ({
      ...project.sessions[1]!,
      key,
      title,
      path: `/c/${key}.jsonl`,
      mode: "chat" as const,
      pinned: true,
    });
    setPinned("/c/c1.jsonl", true);
    setPinned("/c/c2.jsonl", true);
    const p = props();
    const { unmount } = render(
      <AppShell {...p} sidebar={{ ...p.sidebar, projects: [project, two] }} />,
    );
    const order = (): string[] =>
      [...document.querySelectorAll("#side-pinned > [data-pin-key]")].map(
        (el) => (el as HTMLElement).dataset.pinKey!,
      );
    expect(order()).toEqual([project.path, two.path]);
    fireEvent.contextMenu(screen.getByRole("button", { name: "zephyr" }), {
      clientX: 40,
      clientY: 40,
    });
    expect(screen.queryByRole("menuitem", { name: /^Move down/ })).toBeNull();
    fireEvent.click(screen.getByRole("menuitem", { name: /^Move up/ }));
    expect(order()).toEqual([two.path, project.path]);
    expect(JSON.parse(localStorage.getItem("gg-sidebar-pinned-projects") ?? "[]")).toEqual([
      two.path,
      project.path,
    ]);
    unmount();

    const chats = { name: "Chats", path: "/c", sessions: [], busy: false };
    render(
      <AppShell
        {...p}
        sidebar={{
          ...p.sidebar,
          view: "chat",
          modeList: {
            rows: [row("c1", "Plan the launch"), row("c2", "Name ideas")].map((session) => ({
              session,
              project: chats,
            })),
            loading: false,
            error: null,
          },
        }}
      />,
    );
    fireEvent.keyDown(screen.getByRole("button", { name: /Plan the launch/ }), {
      key: "ArrowDown",
      altKey: true,
    });
    expect(order()).toEqual(["/c/c2.jsonl", "/c/c1.jsonl"]);
    expect(p.sidebar.onSession).not.toHaveBeenCalled();
    for (const path of [project.path, two.path]) setProjectPinned(path, false);
    for (const path of ["/c/c1.jsonl", "/c/c2.jsonl"]) setPinned(path, false);
    localStorage.clear();
  });

  it("lifts a pinned session out of its project into Pinned, with the project named", () => {
    const pinned = { ...project.sessions[1]!, pinned: true };
    const p = props();
    render(
      <AppShell
        {...p}
        sidebar={{
          ...p.sidebar,
          projects: [{ ...project, sessions: [project.sessions[0]!, pinned] }],
        }}
      />,
    );
    const section = document.getElementById("side-pinned");
    expect(section?.textContent).toContain("Pricing table");
    expect(section?.textContent).toContain("aurora-store");
    expect(document.getElementById("side-projects")?.textContent).not.toContain("Pricing table");
  });

  it("pins and deletes a goal as a goal, without offering to rename its session file", () => {
    localStorage.clear();
    const goal = {
      ...project.sessions[1]!,
      key: "g1",
      title: "Ship billing",
      path: "/s/goal.jsonl",
      goal: true,
    };
    const goals = { name: "Ship billing", path: "/g", sessions: [goal], busy: false };
    const p = props({
      sidebar: { ...props().sidebar, onRenameSession: vi.fn(), onDeleteSession: vi.fn() },
    });
    render(
      <AppShell
        {...p}
        sidebar={{
          ...p.sidebar,
          view: "goal",
          modeList: { rows: [{ session: goal, project: goals }], loading: false, error: null },
        }}
      />,
    );
    fireEvent.contextMenu(screen.getByRole("button", { name: /Ship billing/ }), {
      clientX: 40,
      clientY: 40,
    });
    expect(screen.queryByRole("menuitem", { name: /^Rename/ })).toBeNull();
    fireEvent.click(screen.getByRole("menuitem", { name: /^Delete/ }));
    expect(p.sidebar.onDeleteSession).toHaveBeenCalledWith(goal);
    fireEvent.contextMenu(screen.getByRole("button", { name: /Ship billing/ }), {
      clientX: 40,
      clientY: 40,
    });
    fireEvent.click(screen.getByRole("menuitem", { name: /^Pin/ }));
    expect(JSON.parse(localStorage.getItem("gg-sidebar-pinned") ?? "[]")).toEqual(["goal:g1"]);
    localStorage.clear();
  });

  it("keeps the rail beside a screen's own list (Settings), so there's a way back", () => {
    const p = props({
      side: <nav aria-label="Settings" />,
      rail: { ...props().rail, current: "settings" },
    });
    render(<AppShell {...p} />);
    expect(screen.getByRole("navigation", { name: "Sections" })).toBeTruthy();
    expect(screen.getByRole("navigation", { name: "Settings" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect(p.rail.onSettings).toHaveBeenCalled();
  });
});

describe("useShell", () => {
  it("remembers a hidden sidebar and toggles it with Cmd/Ctrl+B", () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1280 });
    const { result } = renderHook(() => useShell());
    expect(result.current.layout).toBe("open");
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "b", metaKey: true }));
    });
    expect(result.current.layout).toBe("rail");
    expect(localStorage.getItem("gg-sidebar-hidden")).toBe("1");
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "b", ctrlKey: true }));
    });
    expect(result.current.layout).toBe("open");
    expect(localStorage.getItem("gg-sidebar-hidden")).toBe("0");
  });

  it("opens beside the chat at laptop widths without changing the wide-window preference", () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 950 });
    const { result } = renderHook(() => ({ ...useShell(), peek: usePeekOpen() }));
    expect(result.current.layout).toBe("rail");
    act(() => result.current.toggleSidebar());
    expect(result.current.layout).toBe("open");
    expect(result.current.peek).toBe(false);
    act(() => result.current.toggleSidebar());
    expect(result.current.layout).toBe("rail");
    expect(localStorage.getItem("gg-sidebar-hidden")).toBeNull();
  });

  it("peeks instead of unhiding in a narrow window", () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 800 });
    const { result } = renderHook(() => ({ ...useShell(), peek: usePeekOpen() }));
    expect(result.current.layout).toBe("rail");
    act(() => result.current.toggleSidebar());
    expect(result.current.peek).toBe(true);
    expect(localStorage.getItem("gg-sidebar-hidden")).toBeNull();
  });
});

describe("sidebar right-click menus", () => {
  it("offers a project's actions, picks by letter, and closes on Escape", () => {
    const onHideProject = vi.fn();
    const onRevealProject = vi.fn();
    const p = props();
    render(<AppShell {...p} sidebar={{ ...p.sidebar, onHideProject, onRevealProject }} />);
    const row = screen.getByRole("button", { name: "aurora-store" });
    fireEvent.contextMenu(row, { clientX: 40, clientY: 40 });
    const menu = screen.getByRole("menu", { name: "aurora-store" });
    const items = screen.getAllByRole("menuitem").map((b) => b.textContent);
    expect(items).toEqual([
      "New sessionN",
      "Fold sessionsF",
      "PinP",
      expect.stringMatching(/^(Reveal in Finder|Open folder)R$/),
      "Copy pathC",
      "Remove from listX",
    ]);
    fireEvent.keyDown(menu, { key: "x" });
    expect(onHideProject).toHaveBeenCalledWith(project);
    expect(screen.queryByRole("menu")).toBeNull();

    fireEvent.contextMenu(row, { clientX: 40, clientY: 40 });
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(onRevealProject).not.toHaveBeenCalled();
  });

  it("opens a session elsewhere from its menu, and offers no new window for one already open", () => {
    const onSessionNewWindow = vi.fn();
    const p = props();
    render(<AppShell {...p} sidebar={{ ...p.sidebar, onSessionNewWindow }} />);
    fireEvent.contextMenu(screen.getByRole("button", { name: /Pricing table/ }), {
      clientX: 40,
      clientY: 40,
    });
    fireEvent.click(screen.getByRole("menuitem", { name: /Open in new window/ }));
    expect(onSessionNewWindow).toHaveBeenCalledWith(project.sessions[1], project);

    fireEvent.contextMenu(screen.getByRole("button", { name: /Checkout screens/ }), {
      clientX: 40,
      clientY: 40,
    });
    expect(screen.getByRole("menuitem", { name: /Go to its window/ })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: /Open in new window/ })).toBeNull();
  });

  it("offers a saved session's full menu: rename, pin, open, copy, archive and delete", () => {
    const onRenameSession = vi.fn();
    const onDeleteSession = vi.fn();
    const p = props();
    render(
      <AppShell
        {...p}
        sidebar={{ ...p.sidebar, onRenameSession, onDeleteSession, onSessionNewWindow: vi.fn() }}
      />,
    );
    fireEvent.contextMenu(screen.getByRole("button", { name: /Pricing table/ }), {
      clientX: 40,
      clientY: 40,
    });
    expect(screen.getAllByRole("menuitem").map((b) => b.textContent)).toEqual([
      "RenameR",
      "PinP",
      "New section\u2026S",
      "OpenO",
      "Open in new windowW",
      "Copy titleC",
      "Copy file pathF",
      "ArchiveA",
      "Delete\u2026D",
    ]);
    fireEvent.keyDown(screen.getByRole("menu"), { key: "r" });
    expect(onRenameSession).toHaveBeenCalledWith(project.sessions[1]);

    // One open in another window can't be deleted from here.
    fireEvent.contextMenu(screen.getByRole("button", { name: /Checkout screens/ }), {
      clientX: 40,
      clientY: 40,
    });
    const del = screen.getByRole("menuitem", { name: /Delete/ });
    expect((del as HTMLButtonElement).disabled).toBe(true);
    expect(del.getAttribute("title")).toBe("Close its window first");
    fireEvent.keyDown(screen.getByRole("menu"), { key: "d" });
    expect(onDeleteSession).not.toHaveBeenCalled();
  });
});

describe("deleteBlocked", () => {
  it("lets the session open here be deleted, but not one open elsewhere or still working", async () => {
    const { deleteBlocked } = await import("./SessionSidebar");
    expect(deleteBlocked({ here: true, windowLabel: "main", status: "ok" })).toBeNull();
    expect(deleteBlocked({ here: false, windowLabel: null, status: "ok" })).toBeNull();
    expect(deleteBlocked({ here: false, windowLabel: "project-2", status: "ok" })).toBe(
      "Close its window first",
    );
    expect(deleteBlocked({ here: true, windowLabel: "main", status: "run" })).toBe("Stop it first");
    expect(deleteBlocked({ here: false, windowLabel: null, status: "run" })).toMatch(
      /still working/,
    );
  });
});

describe("AppShell aside", () => {
  it("puts New and Search in the Code title strip and keeps the session search reachable", () => {
    const view = props({ openTabs: <div>Views</div>, aside: <div>App</div> });
    render(<AppShell {...view} />);
    const strip = within(document.querySelector<HTMLElement>(".lstrip")!);
    fireEvent.click(strip.getByRole("button", { name: "New session" }));
    expect(view.rail.onNewSession).toHaveBeenCalledOnce();
    fireEvent.click(strip.getByRole("button", { name: "Search sessions" }));
    expect(document.activeElement).toBe(screen.getByRole("searchbox", { name: "Search sessions" }));
    expect(screen.getByRole("group", { name: "Recents" })).toBeTruthy();
  });

  it("keeps the title inside the full-height chat and sizes the panel from the available room", () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1400);
    const view = props({ overlayHead: true, aside: <div>App</div>, openTabs: <div>Views</div> });
    const { rerender } = render(<AppShell {...view} />);
    const chat = screen.getByRole("region", { name: view.mainLabel });
    expect(chat.parentElement?.classList.contains("wbody")).toBe(true);
    expect(chat.querySelector(":scope > .studio-head .head-title")?.textContent).toBe(
      "New session",
    );
    rerender(<AppShell {...view} asideOpen />);
    expect(document.querySelector(".studio-main")).toBe(chat);
    expect(document.getElementById("app-preview")?.style.getPropertyValue("--aside-w")).toBe(
      "600px",
    );
  });

  it("pins the overlay contents to the chat width, not the moving slot or the rail", () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(960);
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(52);
    const view = props({ layout: "rail", aside: <div>Git</div>, asideOverlay: true });
    const { rerender } = render(<AppShell {...view} />);
    const slot = document.getElementById("app-preview")!;
    expect(slot.style.getPropertyValue("--aside-w")).toBe("908px");
    rerender(<AppShell {...view} asideOpen />);
    expect(slot.style.getPropertyValue("--aside-w")).toBe("908px");
    expect(slot.dataset.width).toBe("440");
  });

  it("keeps the reading column intact, even with a wide saved panel", () => {
    expect(asideWidthFor(2000, null)).toEqual({ width: 1100, min: 440, max: 1200, overlay: false });
    expect(asideWidthFor(1400, 900)).toMatchObject({ width: 600, overlay: false });
    expect(asideWidthFor(1400, 100)).toMatchObject({ width: 440 });
    expect(asideWidthFor(1240, null)).toMatchObject({ width: 440, overlay: false });
    expect(asideWidthFor(1239, null)).toMatchObject({ width: 440, overlay: true });
    expect(asideWidthFor(600, null)).toEqual({ width: 440, min: 440, max: 440, overlay: true });
  });

  it("keeps the aside mounted and inert while closed, and passes the divider's width on", () => {
    const onAsideWidth = vi.fn();
    const aside = <button type="button">Reload page</button>;
    const { rerender } = render(<AppShell {...props({ aside, onAsideWidth })} />);
    const slot = document.getElementById("app-preview")!;
    expect(slot.hasAttribute("inert")).toBe(true);
    expect(slot.hasAttribute("data-open")).toBe(false);
    rerender(<AppShell {...props({ aside, asideOpen: true, asideOverlay: true, onAsideWidth })} />);
    expect(document.getElementById("app-preview")).toBe(slot);
    expect(slot.hasAttribute("inert")).toBe(false);
    expect(slot.hasAttribute("data-overlay")).toBe(true);
    expect(slot.style.getPropertyValue("--aside-w")).toMatch(/px$/);
    slot.dispatchEvent(new CustomEvent("gg-aside-width", { detail: 512 }));
    expect(onAsideWidth).toHaveBeenCalledWith(512);
  });
});

describe("the side panel and session list", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("overlays the chat without folding the list or replacing the thread", () => {
    vi.stubGlobal("innerWidth", 1200);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(884);
    const view = props({ aside: <button>Close panel</button> });
    function Window({ open }: { open: boolean }) {
      const shell = useShell();
      return (
        <AppShell
          {...view}
          layout={shell.layout}
          asideOpen={open}
          asideOverlay={shell.asideOverlay}
          onAsideOverlay={shell.setAsideOverlay}
        />
      );
    }
    const { rerender } = render(<Window open={false} />);
    const list = screen.getByRole("navigation", { name: "Sessions" });
    const thread = screen.getByRole("region", { name: view.mainLabel });
    rerender(<Window open />);
    expect(document.querySelector(".studio-aside[data-open][data-overlay]")).toBeTruthy();
    expect(screen.getByRole("navigation", { name: "Sessions" })).toBe(list);
    expect(thread.hasAttribute("inert")).toBe(true);
    rerender(<Window open={false} />);
    expect(screen.getByRole("region", { name: view.mainLabel })).toBe(thread);
    expect(thread.hasAttribute("inert")).toBe(false);
  });

  it("respects the sidebar toggle when the panel needs to overlay", () => {
    vi.stubGlobal("innerWidth", 1100);
    const { result } = renderHook(() => ({ ...useShell(), peek: usePeekOpen() }));
    act(() => result.current.setAsideOverlay(true));
    expect(result.current.layout).toBe("open");
    act(() => result.current.toggleSidebar());
    expect(result.current.layout).toBe("rail");
    expect(result.current.peek).toBe(false);
    act(() => result.current.setAsideOverlay(false));
    expect(result.current.layout).toBe("rail");
    act(() => result.current.toggleSidebar());
    expect(result.current.layout).toBe("open");
  });
});

describe("the new key", () => {
  it.each([
    ["chat", "New chat"],
    ["goal", "New goal"],
    ["motion", "New video"],
    ["code", "New session"],
  ] as const)("in %s is named %s and shares the title strip with Search", (view, name) => {
    const base = props();
    const onNewSession = vi.fn();
    render(
      <AppShell
        {...base}
        rail={{ ...base.rail, newLabel: NEW_LABEL[view], onNewSession }}
        sidebar={{ ...base.sidebar, view, modeList: { rows: [], loading: false, error: null } }}
      />,
    );
    const nav = screen.getByRole("navigation", { name: "Sessions" });
    expect(within(nav).queryByRole("button", { name })).toBeNull();
    const strip = within(document.querySelector<HTMLElement>(".lstrip")!);
    fireEvent.click(strip.getByRole("button", { name: "Search sessions" }));
    expect(document.activeElement).toBe(within(nav).getByRole("searchbox"));
    fireEvent.click(strip.getByRole("button", { name }));
    expect(onNewSession).toHaveBeenCalledOnce();
    const rail = screen.getByRole("navigation", { name: "Sections" });
    expect(within(rail).queryByRole("button", { name })).toBeNull();
  });

  // Regression: the + came back on Play's and Settings' screens, so every rail key shifted down.
  it("leaves the rail beside any list without a +, Play's and Settings' too", () => {
    const { rerender } = render(
      <AppShell {...props({ list: <nav aria-label="Play">team</nav> })} />,
    );
    const keys = (): (string | null)[] =>
      [...document.querySelectorAll(".lbody > .rail button")].map((b) =>
        b.getAttribute("aria-label"),
      );
    expect(keys().slice(0, 2)).toEqual(["GG Home", "Play"]);
    expect(keys()).not.toContain("New session");
    rerender(<AppShell {...props({ side: <div>settings list</div> })} />);
    expect(keys().slice(0, 2)).toEqual(["GG Home", "Play"]);
    expect(keys()).not.toContain("New session");
  });

  it("keeps the same mode buttons in place when hiding the sidebar", () => {
    const base = props();
    const { rerender } = render(<AppShell {...base} />);
    const modes = () =>
      within(screen.getByRole("navigation", { name: "Sections" }))
        .getAllByRole("button")
        .map((b) => b.getAttribute("aria-label"));
    const shown = modes();
    rerender(<AppShell {...base} layout="rail" />);
    expect(modes().slice(0, 6)).toEqual(shown.slice(0, 6));
    expect(modes()).not.toContain("New session");
  });

  it.each(["rail", "solo"] as const)("keeps Search and New in the %s title row", async (layout) => {
    const base = props({ layout });
    const { rerender } = render(<AppShell {...base} />);
    const top = within(document.querySelector<HTMLElement>(".wtop")!);
    fireEvent.click(top.getByRole("button", { name: "New session" }));
    expect(base.rail.onNewSession).toHaveBeenCalledOnce();
    fireEvent.click(top.getByRole("button", { name: "Search sessions" }));
    expect(base.onToggleSidebar).toHaveBeenCalledOnce();
    rerender(<AppShell {...base} peek />);
    const search = screen.getByRole("searchbox", { name: "Search sessions" });
    await waitFor(() => expect(document.activeElement).toBe(search));
    expect(screen.getAllByRole("button", { name: "New session" })).toHaveLength(1);
  });
});

describe("AppShell's list slot", () => {
  it("swaps only the session list: the brand and sidebar key stay, unlike Settings' side", () => {
    const { rerender } = render(
      <AppShell
        {...props({
          list: <nav aria-label="Play">team</nav>,
          sidebar: { ...props().sidebar, view: "chat" },
        })}
      />,
    );
    expect(screen.getByRole("navigation", { name: "Play" })).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "Sessions" })).toBeNull();
    expect(document.querySelector(".lstrip .app-brand")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Hide sidebar/ })).toBeTruthy();
    rerender(<AppShell {...props({ side: <div>settings list</div> })} />);
    expect(document.querySelector(".lstrip .app-brand")).toBeNull();
  });

  it("keeps the list hidden while the user has hidden the sidebar", () => {
    render(<AppShell {...props({ layout: "rail", list: <nav aria-label="Play">team</nav> })} />);
    expect(document.querySelector(".peek nav[aria-label='Play']")).toBeTruthy();
    expect(document.querySelector(".lcol")).toBeNull();
  });
});

describe("AppShell's sidebar width", () => {
  afterEach(async () => {
    (await import("./sidebar-width")).setSidebarWidth(null);
  });

  it("puts a divider on the open list's edge that sets the list's width, and none when hidden", async () => {
    const { rerender } = render(<AppShell {...props()} />);
    const win = document.querySelector<HTMLElement>(".studio-win")!;
    expect(win.style.getPropertyValue("--side-w")).toBe("248px");
    const divider = screen.getByRole("separator", { name: "Resize the sidebar" });
    expect(divider.closest(".lcol")).toBeTruthy();
    fireEvent.keyDown(divider, { key: "End" });
    expect(win.style.getPropertyValue("--side-w")).toBe("400px");
    rerender(<AppShell {...props({ layout: "rail" })} />);
    expect(screen.queryByRole("separator", { name: "Resize the sidebar" })).toBeNull();
    // The hidden list (the peek) keeps the chosen width.
    expect(win.style.getPropertyValue("--side-w")).toBe("400px");
  });
});

describe("AppShell's project strip", () => {
  it("puts the hidden Code list's projects in the rail, and nothing for other lists", () => {
    const { rerender } = render(<AppShell {...props({ layout: "rail" })} />);
    const rail = screen.getByRole("navigation", { name: "Sections" });
    const strip = within(rail).getByRole("group", { name: "Projects" });
    expect(within(strip).getAllByRole("button")).toHaveLength(1);
    rerender(<AppShell {...props()} />);
    expect(screen.queryByRole("group", { name: "Projects" })).toBeNull();
    rerender(
      <AppShell {...props({ layout: "rail", sidebar: { ...props().sidebar, view: "chat" } })} />,
    );
    expect(screen.queryByRole("group", { name: "Projects" })).toBeNull();
    rerender(<AppShell {...props({ layout: "rail", list: <nav aria-label="Play">team</nav> })} />);
    expect(screen.queryByRole("group", { name: "Projects" })).toBeNull();
  });
});

describe("AppShell's moves", () => {
  /** Stands in for the browser's animations (jsdom has none); `finish` ends them all. */
  function stubAnimations(onStart?: (el: Element) => void): { finish: () => void } {
    const running = new Set<{ onfinish: (() => void) | null }>();
    Element.prototype.animate = vi.fn(function (this: Element) {
      onStart?.(this);
      const flight = {
        onfinish: null as (() => void) | null,
        pause: vi.fn(),
        play: vi.fn(),
        cancel: () => running.delete(flight),
      };
      running.add(flight);
      return flight as unknown as Animation;
    });
    return { finish: () => [...running].forEach((flight) => flight.onfinish?.()) };
  }
  const win = (): HTMLElement => document.querySelector<HTMLElement>(".studio-win")!;
  afterEach(() => {
    Reflect.deleteProperty(Element.prototype, "animate");
    vi.unstubAllGlobals();
  });

  // Regression: hiding or showing the sidebar rebuilt its list at the top, in one frame.
  it("slides the sidebar, keeping its list and the list's place", () => {
    const { finish } = stubAnimations();
    const { rerender } = render(<AppShell {...props()} />);
    const list = screen.getByRole("navigation", { name: "Sessions" });
    const scroller = list.querySelector<HTMLElement>(".side-scroll")!;
    scroller.scrollTop = 120;

    rerender(<AppShell {...props({ layout: "rail" })} />);
    expect(win().dataset.shellDock).toBe("hide");
    expect(Element.prototype.animate).toHaveBeenCalledWith(expect.any(Array), {
      duration: 160,
      easing: "cubic-bezier(0.4, 0, 1, 1)",
    });
    expect(list.isConnected).toBe(true);
    expect(scroller.scrollTop).toBe(120);
    act(finish);
    expect(win().hasAttribute("data-shell-dock")).toBe(false);

    rerender(<AppShell {...props()} />);
    expect(win().dataset.shellDock).toBe("show");
    expect(Element.prototype.animate).toHaveBeenCalledWith(expect.any(Array), {
      duration: 200,
      easing: "cubic-bezier(0.22, 1, 0.36, 1)",
    });
    expect(screen.getByRole("navigation", { name: "Sessions" })).toBe(list);
    expect(document.querySelectorAll(".side-scroll")).toHaveLength(1);
    // Hidden again before it has finished: one move, the newest.
    rerender(<AppShell {...props({ layout: "rail" })} />);
    expect(win().dataset.shellDock).toBe("hide");
    act(finish);
    expect(win().hasAttribute("data-shell-dock")).toBe(false);
  });

  it("starts the sidebar move only once the right panel has its final layout, even on reversal", () => {
    const overlays: boolean[] = [];
    const { finish } = stubAnimations((el) => {
      if (el.classList.contains("shell-shade"))
        overlays.push(Boolean(win().querySelector(".studio-aside[data-overlay]")));
    });
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.closest('[data-layout="open"]') ? 1142 : 1458;
    });
    const view = props({ aside: <div>Git</div>, trail: <button>Commit</button> });
    function Window({ shown }: { shown: boolean }) {
      const shell = useShell();
      return (
        <AppShell
          {...view}
          layout={shown ? "open" : "rail"}
          asideOverlay={shell.asideOverlay}
          onAsideOverlay={shell.setAsideOverlay}
        />
      );
    }
    const { rerender } = render(<Window shown={false} />);
    rerender(<Window shown />);
    expect(overlays).toEqual([true]);
    rerender(<Window shown={false} />);
    expect(overlays).toEqual([true, false]);
    act(finish);
  });

  it("changes at once under reduced motion, and while the window is being resized", () => {
    stubAnimations();
    const { rerender } = render(<AppShell {...props()} />);
    document.documentElement.setAttribute("data-resizing", "");
    rerender(<AppShell {...props({ layout: "rail" })} />);
    document.documentElement.removeAttribute("data-resizing");
    expect(win().hasAttribute("data-shell-dock")).toBe(false);

    vi.stubGlobal("matchMedia", (q: string) => ({
      matches: q.includes("reduce"),
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    rerender(<AppShell {...props()} />);
    expect(win().hasAttribute("data-shell-dock")).toBe(false);
  });
});

it("keeps history controls in the title strip and leaves dialogs and editing shortcuts alone", () => {
  const forward = vi.fn();
  const page = render(<AppShell {...props({ navigation: { forward } })} />);
  const back = screen.getByRole("button", { name: "Back" }) as HTMLButtonElement;
  expect(back.disabled).toBe(true);
  expect(back.closest(".lstrip")).not.toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Forward" }));
  fireEvent.keyDown(window, { key: "]", metaKey: true });
  fireEvent.keyDown(window, { key: "]", ctrlKey: true });
  fireEvent.keyDown(window, { key: "]", ctrlKey: true, shiftKey: true });
  const field = page.container.appendChild(document.createElement("textarea"));
  fireEvent.keyDown(field, { key: "]", ctrlKey: true });
  field.setAttribute("aria-modal", "true");
  fireEvent.keyDown(window, { key: "]", ctrlKey: true });
  expect(forward).toHaveBeenCalledTimes(3);
});
