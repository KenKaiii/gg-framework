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
  it("closes the floating sidebar and keeps a wallpaper draft while resizing", async () => {
    const p = props({ layout: "solo", peek: true });
    const { rerender } = render(<AppShell {...p} />);
    fireEvent.click(screen.getByRole("button", { name: "Backgrounds and themes" }));
    expect(p.onClosePeek).toHaveBeenCalledOnce();
    const dialog = await screen.findByRole("dialog", { name: "Backgrounds and themes" });
    fireEvent.click(within(dialog).getByText("Meadow"));
    rerender(<AppShell {...p} layout="open" peek={false} />);
    expect(screen.getByRole("dialog")).toBe(dialog);
    expect(document.documentElement.dataset.wallpaper).toBe("meadow");
    fireEvent.click(within(dialog).getByText("Cancel"));
    expect(document.documentElement.dataset.wallpaper).toBe("onyx");
  });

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
    expect(fresh[0]?.closest(".rail-island")).not.toBeNull();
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

  it("keeps the mode name and sidebar toggle accessible in every layout", () => {
    const brandAfterToggle = (): void => {
      const brand = document.querySelector(".brand");
      expect(brand?.querySelector(".app-brand")).toBeTruthy();
      expect(brand?.classList.contains("sr-only")).toBe(true);
      const toggle = screen.getByRole("button", { name: /sidebar \(.+B\)$/ });
      expect(toggle.parentElement).toBe(brand?.parentElement);
      expect(toggle.closest(".lstrip, .wtop")).toBeTruthy();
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

  it("focuses session search by shortcut and clears and dismisses it with Escape", () => {
    const onQuery = vi.fn();
    const p = props();
    const { rerender } = render(
      <AppShell {...p} sidebar={{ ...p.sidebar, query: "pri", onQuery }} />,
    );
    const box = screen.getByRole("searchbox", { name: "Search sessions" });
    fireEvent.keyDown(window, { key: "k", metaKey: true });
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

  it("keeps Search out of the title and rail and restores focus after keyboard search", () => {
    render(<AppShell {...props()} />);
    expect(screen.queryByRole("button", { name: "Search sessions" })).toBeNull();
    expect(screen.queryByRole("searchbox")).toBeNull();
    const home = screen.getByRole("button", { name: "GG Home" });
    home.focus();
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const field = screen.getByRole("searchbox");
    expect(document.activeElement).toBe(field);
    fireEvent.keyDown(field, { key: "Escape" });
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(document.activeElement).toBe(home);
  });

  it("keeps the row under the pointer until an outside click dismisses empty Search", () => {
    const p = props();
    render(<AppShell {...p} />);
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const row = screen.getByRole("button", { name: /Pricing table/ });
    fireEvent.mouseDown(row);
    fireEvent.blur(screen.getByRole("searchbox"), { relatedTarget: row });
    expect(screen.getByRole("searchbox")).toBeTruthy();
    fireEvent.mouseUp(row);
    fireEvent.click(row);
    expect(p.sidebar.onSession).toHaveBeenCalledOnce();
    expect(screen.queryByRole("searchbox")).toBeNull();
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
  it("puts New in the Code island and keeps session search reachable by shortcut", () => {
    const view = props({ openTabs: <div>Views</div>, aside: <div>App</div> });
    render(<AppShell {...view} />);
    const island = within(document.querySelector<HTMLElement>(".rail-island")!);
    fireEvent.click(island.getByRole("button", { name: "New session" }));
    expect(view.rail.onNewSession).toHaveBeenCalledOnce();
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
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

  it("shares the title row with a covering panel only when the rail is shown alone", () => {
    const view = props({ overlayHead: true, aside: <div>Git</div>, asideOverlay: true });
    const { rerender } = render(<AppShell {...view} layout="rail" asideOpen />);
    const win = document.querySelector(".studio-win")!;
    expect(win.hasAttribute("data-panel-title")).toBe(true);
    expect(screen.getByRole("button", { name: /Show sidebar/ })).toBeTruthy();
    rerender(<AppShell {...view} layout="rail" />);
    expect(win.hasAttribute("data-panel-title")).toBe(false);
    rerender(<AppShell {...view} layout="rail" asideOpen asideOverlay={false} />);
    expect(win.hasAttribute("data-panel-title")).toBe(false);
    rerender(<AppShell {...view} layout="solo" asideOpen />);
    expect(win.hasAttribute("data-panel-title")).toBe(false);
  });

  it("pins the overlay contents to the chat width, not the moving slot or the rail", () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(900);
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(60);
    const view = props({ layout: "rail", aside: <div>Git</div>, asideOverlay: true });
    const { rerender } = render(<AppShell {...view} />);
    const slot = document.getElementById("app-preview")!;
    expect(slot.style.getPropertyValue("--aside-w")).toBe("840px");
    rerender(<AppShell {...view} asideOpen />);
    expect(slot.style.getPropertyValue("--aside-w")).toBe("840px");
    expect(slot.dataset.width).toBe("440");
  });

  it("keeps the full reading column by default and respects a resized panel", () => {
    expect(asideWidthFor(2000, null)).toEqual({ width: 1100, min: 440, max: 1580, overlay: false });
    expect(asideWidthFor(1400, null)).toMatchObject({ width: 600, overlay: false });
    expect(asideWidthFor(1400, 900)).toMatchObject({ width: 900, overlay: false });
    expect(asideWidthFor(1400, 100)).toMatchObject({ width: 440 });
    expect(asideWidthFor(1240, null)).toMatchObject({ width: 440, overlay: false });
  });

  it("keeps chat beside the panel down to 420px, even with a wide saved panel", () => {
    expect(asideWidthFor(1239, null)).toMatchObject({ width: 440, overlay: false });
    expect(asideWidthFor(876, 900)).toEqual({ width: 456, min: 440, max: 456, overlay: false });
    expect(asideWidthFor(860, null)).toEqual({ width: 440, min: 440, max: 440, overlay: false });
    expect(asideWidthFor(859, null)).toEqual({ width: 440, min: 440, max: 440, overlay: true });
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

  it.each([
    { width: 1200, overlay: false },
    { width: 1183, overlay: true },
  ])("keeps the list and thread mounted at $width px (overlay: $overlay)", ({ width, overlay }) => {
    vi.stubGlobal("innerWidth", width);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(width - 264 - 60);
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
    const panel = document.querySelector(".studio-aside[data-open]");
    expect(panel?.hasAttribute("data-overlay")).toBe(overlay);
    expect(screen.getByRole("navigation", { name: "Sessions" })).toBe(list);
    expect(thread.hasAttribute("inert")).toBe(overlay);
    rerender(<Window open={false} />);
    expect(screen.getByRole("region", { name: view.mainLabel })).toBe(thread);
    expect(thread.hasAttribute("inert")).toBe(false);
  });

  it("switches out of the split in the same resize delivery that gives the panel full width", () => {
    let resize!: () => void;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(private readonly callback: () => void) {}
        observe(element: Element) {
          if (element.matches(".wbody")) resize = this.callback;
        }
        disconnect() {}
      },
    );
    const room = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(900);
    const view = props({ aside: <div>Git</div>, asideOpen: true });
    function Window() {
      const shell = useShell();
      return (
        <AppShell
          {...view}
          asideOverlay={shell.asideOverlay}
          onAsideOverlay={shell.setAsideOverlay}
        />
      );
    }
    render(<Window />);
    const slot = document.querySelector<HTMLElement>(".studio-aside")!;
    act(() => {
      room.mockReturnValue(859);
      resize();
      expect(slot.style.getPropertyValue("--aside-w")).toBe("859px");
      expect(slot.hasAttribute("data-overlay")).toBe(true);
      room.mockReturnValue(860);
      resize();
      expect(slot.style.getPropertyValue("--aside-w")).toBe("440px");
      expect(slot.hasAttribute("data-overlay")).toBe(false);
    });
  });

  it("hands off a covering panel without observing or resizing the title on each frame", () => {
    const observed = new Set<Element>();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe(element: Element) {
          observed.add(element);
        }
        disconnect() {}
      },
    );
    const view = props({ aside: <div>Git</div>, asideOverlay: true });
    const { rerender } = render(<AppShell {...view} />);
    const slot = document.querySelector(".studio-aside")!;
    const thread = screen.getByRole("region", { name: view.mainLabel });
    rerender(<AppShell {...view} asideOpen />);
    expect(thread.hasAttribute("inert")).toBe(true);
    expect(slot.hasAttribute("inert")).toBe(false);
    rerender(<AppShell {...view} />);
    expect(thread.hasAttribute("inert")).toBe(false);
    expect(slot.hasAttribute("inert")).toBe(true);
    expect(observed.has(document.querySelector(".wbody")!)).toBe(true);
    expect(observed.has(slot)).toBe(false);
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
  ] as const)("in %s is named %s inside the rail island", (view, name) => {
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
    const island = within(document.querySelector<HTMLElement>(".rail-island")!);
    expect(screen.queryByRole("button", { name: "Search sessions" })).toBeNull();
    fireEvent.click(island.getByRole("button", { name }));
    expect(onNewSession).toHaveBeenCalledOnce();
    expect(screen.getAllByRole("button", { name })).toHaveLength(1);
  });

  it("keeps the sidebar in the header and groups Home with the modes below New", () => {
    const p = props({ navigation: { back: vi.fn() }, list: <nav aria-label="Play">team</nav> });
    const { rerender } = render(<AppShell {...p} />);
    const island = document.querySelector<HTMLElement>(".rail-island")!;
    const buttons = within(island).getAllByRole("button");
    expect(buttons[0]).toBe(screen.getByRole("button", { name: "New session" }));
    const modes = island.querySelector(".rail-modes");
    expect(buttons[0]?.nextElementSibling?.classList.contains("rsep")).toBe(true);
    expect(modes?.previousElementSibling).toBe(buttons[0]?.nextElementSibling);
    expect(buttons.slice(1).map((b) => b.getAttribute("aria-label"))).toEqual([
      "GG Home",
      "Play",
      "Code",
      "Chat",
      "Goal",
      "Motion",
    ]);
    for (const button of buttons.slice(1)) expect(button.parentElement).toBe(modes);
    expect(within(island).queryByRole("group", { name: "Session history" })).toBeNull();
    expect(island.querySelectorAll(".rsep")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(p.navigation?.back).toHaveBeenCalledOnce();
    fireEvent.click(
      within(document.querySelector<HTMLElement>(".lstrip")!).getByRole("button", {
        name: /Hide sidebar/,
      }),
    );
    expect(p.onToggleSidebar).toHaveBeenCalledOnce();
    rerender(<AppShell {...p} side={<div>settings list</div>} />);
    expect(within(island).queryByRole("button", { name: "New session" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Hide sidebar/ })).toBeNull();
    expect(island.querySelectorAll(".rsep")).toHaveLength(0);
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
    expect(modes().slice(0, 7)).toEqual(shown.slice(0, 7));
    expect(screen.getByRole("button", { name: /Show sidebar/ }).closest(".wtop")).toBeTruthy();
    expect(modes()).toContain("New session");
  });

  it.each(["rail", "solo"] as const)(
    "keeps New and keyboard search reachable in the %s layout",
    async (layout) => {
      const base = props({ layout });
      const { rerender } = render(<AppShell {...base} />);
      const top = within(
        document.querySelector<HTMLElement>(layout === "solo" ? ".wtop" : ".rail-island")!,
      );
      fireEvent.click(top.getByRole("button", { name: "New session" }));
      expect(base.rail.onNewSession).toHaveBeenCalledOnce();
      expect(top.queryByRole("button", { name: "Search sessions" })).toBeNull();
      fireEvent.keyDown(window, { key: "k", metaKey: true });
      expect(base.onToggleSidebar).toHaveBeenCalledOnce();
      rerender(<AppShell {...base} peek />);
      const search = screen.getByRole("searchbox", { name: "Search sessions" });
      await waitFor(() => expect(document.activeElement).toBe(search));
      expect(screen.getAllByRole("button", { name: "New session" })).toHaveLength(1);
    },
  );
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
    expect(win.style.getPropertyValue("--side-w")).toBe("264px");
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

  it("keeps the sidebar visible through mode switches and delayed list arrivals", () => {
    const fades: string[] = [];
    stubAnimations((node) => {
      if (node.matches(".side-host, .side-scroll, .slist, .play-side")) fades.push(node.className);
    });
    const base = props();
    const { rerender } = render(<AppShell {...base} />);
    const host = win().querySelector(".side-host");
    const rail = win().querySelector(".rail-island");
    const scroller = win().querySelector(".side-scroll");
    for (const loading of [true, false]) {
      rerender(
        <AppShell
          {...base}
          sidebar={{ ...base.sidebar, view: "chat", modeList: { rows: [], loading, error: null } }}
        />,
      );
      expect(win().querySelector(".side-scroll")).toBe(scroller);
    }
    rerender(<AppShell {...base} list={<nav className="side play-side">Channels</nav>} />);
    rerender(<AppShell {...base} />);
    expect(win().querySelector(".side-host")).toBe(host);
    expect(win().querySelector(".rail-island")).toBe(rail);
    expect(fades).toEqual([]);
  });

  // Regression: hiding or showing the sidebar rebuilt its list at the top, in one frame.
  it("slides the sidebar, keeping its list and the list's place", () => {
    const { finish } = stubAnimations();
    const { rerender } = render(<AppShell {...props()} />);
    const list = screen.getByRole("navigation", { name: "Sessions" });
    const scroller = list.querySelector<HTMLElement>(".side-scroll")!;
    const island = win().querySelector(".rail-island")!;
    const bounds = vi.spyOn(win(), "getBoundingClientRect");
    scroller.scrollTop = 120;

    rerender(<AppShell {...props({ layout: "rail" })} />);
    expect(win().dataset.shellDock).toBe("hide");
    expect(Element.prototype.animate).toHaveBeenCalledWith(expect.any(Array), {
      duration: 180,
      easing: "cubic-bezier(0.28, 0.08, 0.28, 1)",
    });
    expect(list.isConnected).toBe(true);
    expect(win().querySelector(".wbody > .rail .rail-island")).toBe(island);
    expect(scroller.scrollTop).toBe(120);
    expect(bounds).toHaveBeenCalledTimes(2);
    act(finish);
    expect(win().hasAttribute("data-shell-dock")).toBe(false);

    rerender(<AppShell {...props()} />);
    expect(win().dataset.shellDock).toBe("show");
    expect(Element.prototype.animate).toHaveBeenCalledWith(expect.any(Array), {
      duration: 180,
      easing: "cubic-bezier(0.28, 0.08, 0.28, 1)",
    });
    expect(screen.getByRole("navigation", { name: "Sessions" })).toBe(list);
    expect(win().querySelector(".lbody > .rail .rail-island")).toBe(island);
    expect(document.querySelectorAll(".side-scroll")).toHaveLength(1);
    // Hidden again before it has finished: one move, the newest.
    rerender(<AppShell {...props({ layout: "rail" })} />);
    expect(win().dataset.shellDock).toBe("hide");
    act(finish);
    expect(win().hasAttribute("data-shell-dock")).toBe(false);
  });

  it("keeps the outgoing project critters inside their rail when the list slides back", () => {
    const { finish } = stubAnimations();
    const { rerender } = render(<AppShell {...props({ layout: "rail" })} />);
    const strip = win().querySelector<HTMLElement>(".rail-host > .proj-strip")!;
    const bounds = new DOMRect(6, 210, 40, 80);
    vi.spyOn(strip, "getClientRects").mockReturnValue([bounds] as unknown as DOMRectList);
    vi.spyOn(strip, "getBoundingClientRect").mockReturnValue(bounds);
    rerender(<AppShell {...props()} />);
    expect(strip.parentElement).toBe(win());
    expect(strip.style.left).toBe("6px");
    expect(strip.style.width).toBe("40px");
    expect(strip.style.height).toBe("80px");
    act(finish);
    expect(strip.isConnected).toBe(false);
  });

  it("starts a late first frame together and never rewinds a replacement move", async () => {
    const flights: Animation[] = [];
    Element.prototype.animate = vi.fn(() => {
      const flight = {
        currentTime: 64,
        ready: Promise.resolve(),
        cancel: vi.fn(),
      } as unknown as Animation;
      flights.push(flight);
      return flight;
    });
    const view = props();
    const { rerender } = render(<AppShell {...view} />);
    rerender(<AppShell {...view} layout="rail" />);
    const interrupted = flights.splice(0);
    rerender(<AppShell {...view} />);
    await act(async () => {});
    expect(interrupted.length).toBeGreaterThan(0);
    expect(interrupted.every((a) => a.currentTime === 64)).toBe(true);
    expect(flights.length).toBeGreaterThan(1);
    expect(flights.every((a) => a.currentTime === 1000 / 60)).toBe(true);
  });

  it("reserves the title offset inside its row instead of translating text over the actions", () => {
    const { finish } = stubAnimations();
    vi.spyOn(Element.prototype, "getClientRects").mockReturnValue([
      new DOMRect(),
    ] as unknown as DOMRectList);
    const view = props({ title: "A long title ".repeat(30), trail: <button>Commit</button> });
    const { rerender } = render(<AppShell {...view} />);
    const title = win().querySelector<HTMLElement>(".head-title")!;
    vi.spyOn(title, "getBoundingClientRect").mockReturnValue(new DOMRect(316, 0, 820, 40));
    rerender(<AppShell {...view} layout="rail" />);
    expect(Element.prototype.animate).toHaveBeenCalledWith(
      [
        { marginLeft: "316px", translate: "0px 20px" },
        { marginLeft: "0px", translate: "0px 0px" },
      ],
      expect.objectContaining({ duration: 180 }),
    );
    act(finish);
  });

  it("keeps the full tool track available as the sidebar gives way to the title keys", () => {
    const { finish } = stubAnimations();
    vi.spyOn(Element.prototype, "getClientRects").mockReturnValue([
      new DOMRect(),
    ] as unknown as DOMRectList);
    const view = props({
      aside: <div>Git</div>,
      asideOpen: true,
      asideOverlay: true,
      overlayHead: true,
      openTabs: (
        <div className="open-tabs">
          <div className="open-track" />
        </div>
      ),
    });
    const { rerender } = render(<AppShell {...view} />);
    const track = win().querySelector<HTMLElement>(".open-track")!;
    vi.spyOn(track, "getBoundingClientRect").mockImplementation(
      () => new DOMRect(win().hasAttribute("data-panel-title") ? 444 : 316, 8, 800, 24),
    );
    const animate = vi.spyOn(track, "animate");
    rerender(<AppShell {...view} layout="rail" />);
    expect(animate).toHaveBeenCalledWith(
      [
        expect.objectContaining({ marginLeft: "-128px" }),
        expect.objectContaining({ marginLeft: "0px" }),
      ],
      expect.objectContaining({ duration: 180 }),
    );
    act(finish);
  });

  it("lands Settings at its final width and never slides the hidden list out on return", () => {
    const { finish } = stubAnimations();
    const hidden = props({ layout: "rail" });
    const settings = props({ side: <div>Settings pages</div>, bareHead: true });
    const { rerender } = render(<AppShell {...hidden} />);
    rerender(<AppShell {...settings} />);
    expect(win().querySelector(".lcol")?.textContent).toContain("Settings pages");
    expect(win().dataset.shellDock).toBeUndefined();
    expect(win().querySelector(":scope > .proj-strip")).toBeNull();
    rerender(<AppShell {...hidden} />);
    expect(win().dataset.shellDock).toBeUndefined();
    expect(win().querySelector(".peek")?.hasAttribute("inert")).toBe(true);
    rerender(<AppShell {...props()} />);
    expect(win().dataset.shellDock).toBe("show");
    rerender(<AppShell {...settings} />);
    expect(win().dataset.shellDock).toBeUndefined();
    act(finish);
    expect(win().querySelector(".lcol")?.textContent).toContain("Settings pages");
  });

  it("drops an in-flight sidebar move when Play replaces the list", () => {
    stubAnimations();
    const { rerender } = render(<AppShell {...props()} />);
    rerender(<AppShell {...props({ layout: "rail" })} />);
    expect(win().dataset.shellDock).toBe("hide");
    rerender(<AppShell {...props({ layout: "rail", list: <nav>Channels</nav> })} />);
    expect(win().dataset.shellDock).toBeUndefined();
  });

  it("slides the split clip over stationary tools and reverses from the visible edge", () => {
    const { finish } = stubAnimations();
    vi.spyOn(Element.prototype, "getClientRects").mockReturnValue([
      new DOMRect(0, 0, 1600, 900),
    ] as unknown as DOMRectList);
    const view = props({
      aside: <div>Changes</div>,
      children: (
        <div className="transcript-frame">
          <div className="transcript" />
        </div>
      ),
    });
    const { rerender } = render(<AppShell {...view} />);
    const write = vi.fn();
    Object.defineProperty(win().querySelector(".transcript")!, "scrollTop", {
      get: () => 2824,
      set: write,
    });
    const aside = win().querySelector<HTMLElement>(".studio-aside")!;
    const panel = win().querySelector<HTMLElement>(".studio-aside-panel")!;
    const edge = vi
      .spyOn(aside, "getBoundingClientRect")
      .mockReturnValue(new DOMRect(1600, 0, 0, 900));
    vi.spyOn(panel, "getBoundingClientRect").mockReturnValue(new DOMRect(1100, 0, 500, 900));
    const frame = win().querySelector<HTMLElement>(".transcript-frame")!;
    const thread = (frame.animate = vi.fn(frame.animate.bind(frame)));
    const clip = (aside.animate = vi.fn(aside.animate.bind(aside)));
    const tools = (panel.animate = vi.fn(panel.animate.bind(panel)));
    rerender(<AppShell {...view} asideOpen />);
    expect(win().dataset.shellSplit).toBe("slide");
    expect(clip.mock.calls[0]?.[0]).toEqual([
      { width: "0px", opacity: 0 },
      { width: "500px", opacity: 1 },
    ]);
    expect(tools).not.toHaveBeenCalled();
    edge.mockReturnValue(new DOMRect(1400, 0, 200, 900));
    rerender(<AppShell {...view} />);
    expect(clip.mock.calls[clip.mock.calls.length - 1]?.[0]).toEqual([
      { width: "200px", opacity: 0.4 },
      { width: "0px", opacity: 0 },
    ]);
    expect(tools).not.toHaveBeenCalled();
    expect(thread).not.toHaveBeenCalled();
    finish();
    expect(win().hasAttribute("data-shell-split")).toBe(false);
    // At 90% zoom WebKit rounds even an identical assignment down a pixel.
    expect(write).not.toHaveBeenCalled();
  });

  it("starts a panel reversal from the displayed chat opacity", () => {
    const { finish } = stubAnimations();
    vi.spyOn(Element.prototype, "getClientRects").mockReturnValue([
      new DOMRect(),
    ] as unknown as DOMRectList);
    const view = props({
      aside: <div>Preview</div>,
      asideOpen: true,
      children: <div className="transcript-frame" />,
    });
    const { rerender } = render(<AppShell {...view} />);
    rerender(<AppShell {...view} asideExpanded />);
    const chat = win().querySelector<HTMLElement>(".transcript-frame")!;
    const load = { animationName: "dissolve-in", finish: vi.fn() };
    const live = { animationName: "fade-in", finish: vi.fn() };
    Object.defineProperty(chat, "getAnimations", { value: () => [load, live] });
    chat.style.opacity = "0.4";
    const animate = vi.spyOn(chat, "animate");
    rerender(<AppShell {...view} />);
    expect(animate).toHaveBeenCalledWith(
      [{ opacity: 0.4 }, { opacity: 1 }],
      expect.objectContaining({ duration: 200 }),
    );
    expect(load.finish).toHaveBeenCalledOnce();
    expect(live.finish).not.toHaveBeenCalled();
    act(finish);
    expect(win().dataset.shellPanel).toBeUndefined();
  });

  it("uncovers the chat and its blur together when closing an expanded panel", () => {
    const { finish } = stubAnimations();
    vi.spyOn(Element.prototype, "getClientRects").mockReturnValue([
      new DOMRect(),
    ] as unknown as DOMRectList);
    const view = props({ aside: <div>Preview</div> });
    const { rerender } = render(<AppShell {...view} asideOpen asideExpanded />);
    const main = win().querySelector<HTMLElement>(".studio-main")!;
    const aside = win().querySelector<HTMLElement>(".studio-aside")!;
    vi.spyOn(main, "getBoundingClientRect").mockReturnValue(new DOMRect(300, 0, 1200, 800));
    vi.spyOn(aside, "getBoundingClientRect").mockReturnValue(new DOMRect(300, 0, 1200, 800));
    const animate = vi.spyOn(main, "animate");
    rerender(<AppShell {...view} asideOpen={false} />);
    expect(win().dataset.shellPanel).toBe("reveal");
    expect(aside.animate).toHaveBeenCalledWith(
      [
        expect.objectContaining({ marginLeft: "0px" }),
        expect.objectContaining({ marginLeft: "1200px" }),
      ],
      expect.any(Object),
    );
    expect(animate).toHaveBeenCalledWith(
      [{ "--shell-cut": "1200px" }, { "--shell-cut": "0px" }],
      expect.any(Object),
    );
    act(finish);
    expect(win().dataset.shellPanel).toBeUndefined();
  });

  it("moves the rail title with the panel rather than clipping its backdrop", () => {
    const { finish } = stubAnimations();
    vi.spyOn(Element.prototype, "getClientRects").mockReturnValue([
      new DOMRect(),
    ] as unknown as DOMRectList);
    const view = props({ layout: "rail", overlayHead: true, aside: <div>Preview</div> });
    const { rerender } = render(<AppShell {...view} asideOpen asideExpanded />);
    const body = win().querySelector<HTMLElement>(".wbody")!;
    const aside = win().querySelector<HTMLElement>(".studio-aside")!;
    const top = win().querySelector<HTMLElement>(".wtop")!;
    vi.spyOn(body, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 1600, 800));
    vi.spyOn(aside, "getBoundingClientRect").mockReturnValue(new DOMRect(52, 0, 1548, 800));
    const animate = vi.spyOn(top, "animate");
    rerender(<AppShell {...view} asideOpen={false} />);
    expect(animate).toHaveBeenCalledWith(
      [{ right: "1548px" }, { right: "0px" }],
      expect.objectContaining({ duration: 200 }),
    );
    act(finish);
    expect(win().dataset.shellPanel).toBeUndefined();
  });

  it("does not animate another session's saved panel layout as a user expansion", () => {
    stubAnimations();
    vi.spyOn(Element.prototype, "getClientRects").mockReturnValue([
      new DOMRect(),
    ] as unknown as DOMRectList);
    const panel = props({ aside: <div>Preview</div>, asideOpen: true, panelSession: "one" });
    const { rerender } = render(<AppShell {...panel} />);
    rerender(<AppShell {...panel} asideExpanded panelSession="two" />);
    expect(win().hasAttribute("data-expanded")).toBe(true);
    expect(win().dataset.shellPanel).toBeUndefined();
    rerender(<AppShell {...panel} panelSession="two" />);
    expect(win().dataset.shellPanel).toBe("collapse");
    rerender(<AppShell {...panel} />);
    expect(win().dataset.shellPanel).toBeUndefined();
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
      return this.closest('[data-layout="open"]') ? 816 : 1140;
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

  it("settles the sidebar without starting flights in a hidden window", () => {
    stubAnimations();
    const { rerender } = render(<AppShell {...props()} />);
    vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    rerender(<AppShell {...props({ layout: "rail" })} />);
    expect(win().dataset.layout).toBe("rail");
    expect(win().hasAttribute("data-shell-dock")).toBe(false);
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
