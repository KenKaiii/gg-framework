// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./studio-ticker", () => ({
  subscribeTick: () => () => {},
  studioMotionAllowed: () => false,
}));
const api = vi.hoisted(() => ({
  createPlayChannel: vi.fn(),
  addPlayFolder: vi.fn(),
  updatePlayChannel: vi.fn(),
  getPlayState: vi.fn(),
  // Never settles: the pane's memory section has its own tests.
  playMemory: vi.fn(() => new Promise(() => {})),
  deletePlayMemory: vi.fn(),
  isPlayMemoryChangeEvent: () => false,
  subscribe: () => () => {},
}));
vi.mock("./agent", () => api);

import { PlaySidebar, coderUnread, leadUnread } from "./PlaySidebar";
import { dotLookFor } from "./CritterMark";
import {
  PlayChannelEmpty,
  PlayTabTitle,
  PlayView,
  currentPlayThread,
  playPlaceOf,
  playThreadOf,
} from "./PlayView";
import { PlayChannelNew, validChannelName } from "./PlayChannelNew";
import { PlayProjectsPane } from "./PlayProjectsPane";
import type { PlayChannelState, PlayRiskyKind, PlayState } from "./agent";

const critter = { body: "round", ears: "none", eyes: "big", tint: "sky" } as const;

function channel(id: string, extra: Partial<PlayChannelState> = {}): PlayChannelState {
  return {
    id,
    name: id,
    lead: { name: id === "crew" ? "Kapitan" : "Taichō", critter },
    folders: [],
    about: {},
    coders: [],
    watch: { ci: true, pr: true },
    projectWatch: {},
    allowSteps: [],
    createdAt: "2026-12-07T00:00:00.000Z",
    dir: `/home/.gg/play/channels/${id}`,
    status: "idle",
    reading: [],
    ...extra,
  };
}

const STATE: PlayState = {
  channels: [
    channel("crew", {
      folders: ["/work/yaatuber", "/work/site"],
      about: { "/work/yaatuber": "A video editor for YouTubers.\nTauri app." },
      reading: ["/work/site"],
      leadSessionPath: "/s/crew.jsonl",
      status: "working",
      coders: [
        {
          project: "/work/yaatuber",
          sessionPath: "/s/yt.jsonl",
          title: "Fix the export",
          status: "working",
          queued: 1,
        },
        {
          project: "/work/site",
          sessionPath: "/s/site.jsonl",
          title: "New page",
          status: "asking",
          queued: 0,
        },
      ],
    }),
    channel("ops"),
  ],
  requests: [
    {
      sessionId: "c1",
      channelId: "crew",
      project: null,
      sessionPath: "/s/crew.jsonl",
      askId: "a1",
      questions: [],
    },
    {
      sessionId: "k1",
      channelId: "crew",
      project: "/work/site",
      sessionPath: "/s/site.jsonl",
      askId: "a2",
      questions: [],
    },
  ],
};

const getContext = vi.fn(() => null);

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(getContext as never);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  api.createPlayChannel.mockReset();
});

function sidebar(overrides: Partial<Parameters<typeof PlaySidebar>[0]> = {}) {
  const props = {
    state: STATE,
    current: null,
    onChannel: vi.fn(),
    onCoder: vi.fn(),
    ...overrides,
  };
  render(<PlaySidebar {...props} />);
  return props;
}

const rowNames = (): (string | undefined)[] =>
  screen
    .getAllByRole("button")
    .filter((b) => b.classList.contains("play-row"))
    .map((b) => b.getAttribute("aria-label")?.split(",")[0]);

describe("PlaySidebar", () => {
  it("opens with New channel and Search, each with its shortcut", () => {
    const onNewChannel = vi.fn();
    sidebar({ onNewChannel });
    const top = document.querySelector<HTMLElement>(".side-top")!;
    const fresh = within(top).getByRole("button", { name: "New channel" });
    expect(fresh.getAttribute("aria-keyshortcuts")).toMatch(/^(Meta|Control)\+N$/);
    fireEvent.click(fresh);
    expect(onNewChannel).toHaveBeenCalledOnce();
    expect(within(top).getByRole("searchbox", { name: "Search channels and coders" })).toBeTruthy();
  });

  it("lists each channel as a group: its captain, then its live coders", () => {
    const props = sidebar();
    expect(screen.getByRole("region", { name: "#crew" })).toBeTruthy();
    expect(rowNames()).toEqual(["Kapitan", "yaatuber", "site", "Taichō"]);
    expect(screen.getByRole("button", { name: "Kapitan, 2 projects, 1 unread" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "site, Coder, 1 unread" })).toBeTruthy();
    // A live coder's line is its job's title.
    expect(screen.getByText("Fix the export · 1 waiting")).toBeTruthy();
    // The asking coder and the captain (its own question) both say so.
    expect(screen.getAllByText("Needs you")).toHaveLength(2);
    expect(screen.getByText("Add projects to start")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Kapitan/ }));
    expect(props.onChannel).toHaveBeenCalledWith(STATE.channels[0]);
    fireEvent.click(screen.getByRole("button", { name: /^yaatuber/ }));
    expect(props.onCoder).toHaveBeenCalledWith(STATE.channels[0], STATE.channels[0]!.coders[0]);
  });

  it("never paints a coder in its captain's colour, and spins its working rows (regression)", () => {
    // A project whose own colour is the captain's sky.
    const sky = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l"]
      .map((n) => `/work/${n}`)
      .find((p) => dotLookFor(p).tint === "sky")!;
    expect(sky).toBeTruthy();
    const crew: PlayChannelState = {
      ...STATE.channels[0]!,
      folders: [sky],
      reading: [],
      coders: [
        { project: sky, sessionPath: "/s/k.jsonl", title: "Ship it", status: "working", queued: 0 },
      ],
    };
    const { container } = render(
      <PlaySidebar
        state={{ channels: [crew], requests: [] }}
        current={null}
        onChannel={vi.fn()}
        onCoder={vi.fn()}
      />,
    );
    const tints = [...container.querySelectorAll(".play-row .dot-critter")].map((el) =>
      el.getAttribute("data-tint"),
    );
    expect(tints[0]).toBe("sky");
    expect(tints[1]).not.toBe("sky");
    // Both rows run: a turning ring and a sweeping line, never a bare "Working…".
    for (const text of ["Leading 1 coder", "Ship it"]) {
      const line = screen.getByText(text);
      expect(line.classList.contains("shimmer-text")).toBe(true);
      expect(line.closest(".play-pv")?.querySelector("canvas.ring")).toBeTruthy();
    }
    expect(screen.queryByText("Working…")).toBeNull();
    // The captain shows a dot in its running coder's colour.
    const dots = container.querySelectorAll(".play-crew i");
    expect(dots).toHaveLength(1);
    expect((dots[0] as HTMLElement).style.background).toBe(`var(--play-${tints[1]})`);
  });

  it("marks the open captain or coder", () => {
    sidebar({
      current: {
        kind: "coder",
        channelId: "crew",
        project: "/work/site",
        sessionPath: "/s/site.jsonl",
      },
    });
    expect(screen.getByRole("button", { name: /^site/ }).getAttribute("aria-current")).toBe("true");
    cleanup();
    // An earlier job's session in the same project isn't the live row.
    sidebar({
      current: {
        kind: "coder",
        channelId: "crew",
        project: "/work/site",
        sessionPath: "/s/old.jsonl",
      },
    });
    expect(screen.getByRole("button", { name: /^site/ }).getAttribute("aria-current")).toBeNull();
    expect(
      screen.getByRole("button", { name: /^Kapitan/ }).getAttribute("aria-current"),
    ).toBeNull();
  });

  // Regression: coders were drawn at the captain's size, flush with it.
  it("draws a coder as Code's session row: one line, a project-sized critter, its unread a dot", () => {
    sidebar();
    const coder = screen.getByRole("button", { name: "site, Coder, 1 unread" });
    expect(coder.classList.contains("play-coder")).toBe(true);
    expect(coder.querySelector(".play-chip, .play-badge, .play-hd")).toBeNull();
    expect(coder.querySelector(".proj-tile-mark")?.getAttribute("data-status")).toBe("ask");
    const captain = screen.getByRole("button", { name: /^Kapitan/ });
    expect(captain.classList.contains("play-coder")).toBe(false);
    expect(captain.querySelector(".play-badge")?.textContent).toBe("1");
  });

  it("moves a channel with Alt+Down on its heading, and remembers the order", () => {
    sidebar();
    expect(screen.getByRole("button", { name: "#crew", expanded: true })).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("button", { name: "#crew", expanded: true }), {
      key: "ArrowDown",
      altKey: true,
    });
    expect(rowNames()).toEqual(["Taichō", "Kapitan", "yaatuber", "site"]);
    cleanup();
    sidebar();
    expect(rowNames()).toEqual(["Taichō", "Kapitan", "yaatuber", "site"]);
  });

  it("folds a channel's group shut, and remembers it", () => {
    sidebar();
    fireEvent.click(screen.getByRole("button", { name: "#crew", expanded: true }));
    expect(rowNames()).toEqual(["Taichō"]);
    cleanup();
    sidebar();
    expect(rowNames()).toEqual(["Taichō"]);
  });

  it("filters by search, with no All/Unread tabs", () => {
    sidebar();
    expect(screen.queryByRole("tab")).toBeNull();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "yaat" } });
    expect(rowNames()).toEqual(["yaatuber"]);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "ops" } });
    expect(rowNames()).toEqual(["Taichō"]);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zzz" } });
    expect(screen.getByText("No matches.")).toBeTruthy();
  });

  it("opens a channel's Space pane from its right-click menu", () => {
    const onOpenProjects = vi.fn();
    sidebar({ onOpenProjects });
    // No "…" keys on the rows: the captain's right-click menu holds everything.
    expect(screen.queryByRole("button", { name: /^More for/ })).toBeNull();
    fireEvent.contextMenu(screen.getByRole("button", { name: /^Kapitan/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Space/ }));
    expect(onOpenProjects).toHaveBeenCalledWith(STATE.channels[0]);
  });

  it("renames, flips the watchers and removes a channel from its … menu", async () => {
    const onUpdateChannel = vi.fn(async () => {});
    const onRemoveChannel = vi.fn(async () => {});
    sidebar({ onUpdateChannel, onRemoveChannel });
    fireEvent.contextMenu(screen.getByRole("button", { name: /^Kapitan/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Rename/ }));
    fireEvent.change(screen.getByLabelText(/Name/), { target: { value: "launch" } });
    fireEvent.click(screen.getByRole("button", { name: "Rename" }));
    await waitFor(() => expect(onUpdateChannel).toHaveBeenCalledWith("crew", { name: "launch" }));
    fireEvent.contextMenu(screen.getByRole("button", { name: /^Kapitan/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Stop watching CI/ }));
    expect(onUpdateChannel).toHaveBeenLastCalledWith("crew", { watch: { ci: false } });
    cleanup();
    sidebar({
      state: { ...STATE, channels: [channel("crew", { watch: { ci: true, pr: false } })] },
      onUpdateChannel,
      onRemoveChannel,
    });
    fireEvent.contextMenu(screen.getByRole("button", { name: /^Kapitan/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: /^Watch PRs/ }));
    expect(onUpdateChannel).toHaveBeenLastCalledWith("crew", { watch: { pr: true } });
    cleanup();
    // The menu speaks for every project: one still watching PRs offers Stop, for all of them.
    sidebar({
      state: {
        ...STATE,
        channels: [
          channel("crew", {
            folders: ["/work/site", "/work/api"],
            watch: { ci: true, pr: false },
            projectWatch: { "/work/site": { ci: false, pr: true } },
          }),
        ],
      },
      onUpdateChannel,
      onRemoveChannel,
    });
    fireEvent.contextMenu(screen.getByRole("button", { name: /^Kapitan/ }));
    expect(screen.getByRole("menuitem", { name: /^Stop watching CI/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("menuitem", { name: /^Stop watching PRs/ }));
    expect(onUpdateChannel).toHaveBeenLastCalledWith("crew", { watch: { pr: false } });
    fireEvent.contextMenu(screen.getByRole("button", { name: /^Kapitan/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Remove/ }));
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(onRemoveChannel).toHaveBeenCalledWith("crew"));
  });

  it("offers New channel when there are none, and says why the channels couldn't load", () => {
    sidebar({ state: { channels: [], requests: [] } });
    expect(screen.getByText("No channels yet. Choose New channel to start one.")).toBeTruthy();
    cleanup();
    const onRetry = vi.fn();
    sidebar({ state: null, loadError: "daemon gone", onRetry });
    expect(screen.getByRole("alert").textContent).toContain("daemon gone");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalled();
  });

  it("counts the captain's and each coder's questions apart", () => {
    const crew = STATE.channels[0]!;
    expect(leadUnread(crew, STATE.requests)).toBe(1);
    expect(coderUnread(crew, crew.coders[1]!, STATE.requests)).toBe(1);
    expect(coderUnread(crew, crew.coders[0]!, STATE.requests)).toBe(0);
    // A question from a coder with no live row (an earlier job reopened) lands on the captain.
    const late = {
      ...STATE.requests[1]!,
      sessionId: "k0",
      askId: "a3",
      sessionPath: "/s/site-old.jsonl",
    };
    expect(leadUnread(crew, [...STATE.requests, late])).toBe(2);
    expect(coderUnread(crew, crew.coders[1]!, [...STATE.requests, late])).toBe(1);
  });

  it("shows a waiting job's title, and no rows once jobs end", () => {
    const crew = STATE.channels[0]!;
    sidebar({
      state: {
        channels: [
          {
            ...crew,
            coders: [
              {
                project: "/work/site",
                sessionPath: null,
                title: "Add tests",
                status: "queued",
                queued: 1,
              },
            ],
          },
        ],
        requests: [],
      },
    });
    expect(screen.getByText("Waiting: Add tests")).toBeTruthy();
    cleanup();
    sidebar({ state: { channels: [{ ...crew, coders: [] }], requests: [] } });
    expect(rowNames()).toEqual(["Kapitan"]);
  });
});

describe("PlayChannelNew", () => {
  it("takes one word of letters, digits and dashes, up to 10 characters", async () => {
    const made = channel("web-app");
    api.createPlayChannel.mockResolvedValue(made);
    api.addPlayFolder.mockResolvedValue([]);
    const props = {
      onPickProjects: vi.fn(async () => ["/work/site", "/work/api"]),
      onCancel: vi.fn(),
      onCreated: vi.fn(),
    };
    render(<PlayChannelNew {...props} />);
    const name = screen.getByLabelText("Channel name") as HTMLInputElement;
    expect(name.maxLength).toBe(10);
    const create = screen.getByRole("button", { name: "Create channel" }) as HTMLButtonElement;
    expect(create.disabled).toBe(true);
    // Anything a name can't hold never lands; a dangling dash keeps Create off.
    fireEvent.change(name, { target: { value: "two words!" } });
    expect(name.value).toBe("twowords");
    fireEvent.change(name, { target: { value: "web-" } });
    expect(create.disabled).toBe(true);
    expect(screen.queryByText(/One word/)).toBeNull();
    fireEvent.change(name, { target: { value: "#web-app" } });
    // A good name still needs a project.
    expect(create.disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await screen.findByText("site");
    fireEvent.click(screen.getByRole("button", { name: "Remove api" }));
    // It folds shut first, and only leaves once that ends.
    const row = screen.getByText("api").closest("li")!;
    expect(row.hasAttribute("data-leaving")).toBe(true);
    // jsdom runs no CSS, and React listens under the prefixed name here: end it as the browser would.
    for (const type of ["animationend", "webkitAnimationEnd"])
      act(() => void row.dispatchEvent(new Event(type, { bubbles: true })));
    expect(screen.queryByText("api")).toBeNull();
    expect(create.disabled).toBe(false);
    fireEvent.click(create);
    await waitFor(() => expect(props.onCreated).toHaveBeenCalledWith(made, []));
    expect(api.createPlayChannel).toHaveBeenCalledWith({ name: "web-app" });
    expect(api.addPlayFolder.mock.calls).toEqual([["web-app", "/work/site"]]);
  });

  it("sets each project's watchers, or all at once, and creates with them", async () => {
    const made = channel("web");
    api.createPlayChannel.mockResolvedValue(made);
    api.addPlayFolder.mockClear().mockResolvedValue([]);
    api.updatePlayChannel.mockClear().mockResolvedValue(made);
    const props = {
      onPickProjects: vi.fn(async () => ["/work/site", "/work/api"]),
      onCancel: vi.fn(),
      onCreated: vi.fn(),
    };
    render(<PlayChannelNew {...props} />);
    fireEvent.change(screen.getByLabelText("Channel name"), { target: { value: "web" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await screen.findByText("site");
    const pressed = (name: string) => {
      const toggle = screen.getByRole("switch", { name });
      return toggle.hasAttribute("data-mixed") ? "mixed" : toggle.getAttribute("aria-checked");
    };
    // Both on by default, for every project.
    expect(pressed("Watch CI in site")).toBe("true");
    expect(pressed("Watch PRs in all projects")).toBe("true");
    fireEvent.click(screen.getByRole("switch", { name: "Watch PRs in all projects" }));
    expect(pressed("Watch PRs in site")).toBe("false");
    expect(pressed("Watch PRs in api")).toBe("false");
    fireEvent.click(screen.getByRole("switch", { name: "Watch CI in api" }));
    expect(pressed("Watch CI in all projects")).toBe("mixed");
    fireEvent.click(screen.getByRole("button", { name: "Create channel" }));
    await waitFor(() => expect(props.onCreated).toHaveBeenCalledWith(made, []));
    // No project watches PRs, so the channel's default is off too; api differs from it.
    expect(api.updatePlayChannel).toHaveBeenCalledWith("web", { watch: { ci: true, pr: false } });
    expect(api.addPlayFolder.mock.calls).toEqual([
      ["web", "/work/site"],
      ["web", "/work/api", { ci: false, pr: false }],
    ]);
  });

  it("says why it couldn't start, and closes on Cancel", async () => {
    api.createPlayChannel.mockRejectedValue(new Error("There's already a channel called web"));
    const props = {
      onPickProjects: vi.fn(async () => ["/work/site"]),
      onCancel: vi.fn(),
      onCreated: vi.fn(),
    };
    render(<PlayChannelNew {...props} />);
    fireEvent.change(screen.getByLabelText("Channel name"), { target: { value: "web" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await screen.findByText("site");
    fireEvent.click(screen.getByRole("button", { name: "Create channel" }));
    expect((await screen.findByRole("alert")).textContent).toContain("already a channel");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(props.onCancel).toHaveBeenCalled();
  });

  it("checks names like the sidecar", () => {
    for (const ok of ["a", "Web-App", "ops-2", "x".repeat(10)])
      expect(validChannelName(ok)).toBe(true);
    for (const bad of ["", "a b", "-a", "a-", "a--b", "x".repeat(11), "a.b"])
      expect(validChannelName(bad)).toBe(false);
  });
});

describe("Play threads", () => {
  it("knows a captain by its channel's folder and a coder by its session", () => {
    // A coder session says where it belongs, so an ended job's session still opens as a coder.
    const ended = playThreadOf(STATE, "/work/site", "/s/old.jsonl", {
      channelId: "crew",
      project: "/work/site",
    });
    expect(ended).toMatchObject({ kind: "coder", project: "/work/site", coder: null });
    expect(playPlaceOf(ended)).toEqual({
      kind: "coder",
      channelId: "crew",
      project: "/work/site",
      sessionPath: "/s/old.jsonl",
    });
    expect(
      playThreadOf(STATE, "/work/site", "/s/site.jsonl", {
        channelId: "crew",
        project: "/work/site",
      }),
    ).toMatchObject({ coder: { title: "New page" } });
    expect(playThreadOf(STATE, "/home/.gg/play/channels/crew/", null)).toMatchObject({
      kind: "channel",
      channel: { id: "crew" },
    });
    const coder = playThreadOf(STATE, "/work/site", "/s/site.jsonl");
    expect(coder).toMatchObject({ kind: "coder", project: "/work/site", channel: { id: "crew" } });
    expect(playPlaceOf(coder)).toEqual({
      kind: "coder",
      channelId: "crew",
      project: "/work/site",
      sessionPath: "/s/site.jsonl",
    });
    expect(playThreadOf(STATE, "/work/site", "/s/other.jsonl")).toBeNull();
    expect(playThreadOf(STATE, "/home/.gg/play/lead", null)).toBeNull();
  });

  it("keeps the thread being opened while the switch has no session yet (regression)", () => {
    const opening = { cwd: "/home/.gg/play/channels/crew", sessionPath: "/s/crew.jsonl" };
    expect(currentPlayThread(STATE, null, opening)).toMatchObject({ kind: "channel" });
    expect(currentPlayThread(STATE, { cwd: "/work/app" }, opening)).toBeNull();
    expect(currentPlayThread(STATE, null, null)).toBeNull();
  });

  it("titles the tab with the channel, or the coder's project", () => {
    render(<PlayTabTitle thread={{ kind: "channel", channel: STATE.channels[0]! }} />);
    expect(screen.getByText("#crew")).toBeTruthy();
    cleanup();
    render(
      <PlayTabTitle
        thread={{
          kind: "coder",
          channel: STATE.channels[0]!,
          project: "/work/site",
          sessionPath: null,
          coder: null,
        }}
      />,
    );
    expect(screen.getByText("site")).toBeTruthy();
    expect(screen.getByText("Coder in #crew")).toBeTruthy();
  });
});

describe("PlayView", () => {
  it("offers a retry when Play couldn't open, and New channel when there are none", () => {
    const retry = vi.fn();
    render(<PlayView error="boom" onRetry={retry} />);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalled();
    cleanup();
    const onNewChannel = vi.fn();
    const { container } = render(
      <PlayView error={null} onRetry={retry} onNewChannel={onNewChannel} />,
    );
    expect(container.querySelector(".session-dunes")).toBeNull();
    expect(container.querySelector(".hero, .yaa")).toBeNull();
    expect(container.querySelector(".dot-critter")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "New channel" }));
    expect(onNewChannel).toHaveBeenCalled();
  });

  it("shows an empty channel's captain with Add projects, and the projects being read", () => {
    const onAddProjects = vi.fn();
    render(<PlayChannelEmpty channel={STATE.channels[1]!} onAddProjects={onAddProjects} />);
    expect(screen.getByText(/captain of #ops/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add projects" }));
    expect(onAddProjects).toHaveBeenCalled();
    cleanup();
    render(<PlayChannelEmpty channel={STATE.channels[0]!} onAddProjects={onAddProjects} />);
    expect(screen.getByRole("status").textContent).toBe("Reading 1 project…");
    expect(document.querySelector(".play-view-face .dot-critter")).toBeTruthy();
    expect(document.querySelector(".yaa")).toBeNull();
    expect(within(screen.getByRole("list", { name: "Projects being read" })).getByText("site"));
  });
});

describe("PlayProjectsPane", () => {
  function openApprovals() {
    fireEvent.click(screen.getByRole("button", { name: "Open another view" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Approvals" }));
    expect(screen.getByRole("tab", { name: "Approvals", selected: true })).toBeTruthy();
  }
  const crew = STATE.channels[0]!;
  const pane = (over: Partial<Parameters<typeof PlayProjectsPane>[0]> = {}) => {
    const props = {
      channel: crew,
      open: true,
      overlay: false,
      onAdd: vi.fn(async () => {}),
      onRemove: vi.fn(async () => {}),
      onSetAbout: vi.fn(async () => {}),
      onRefresh: vi.fn(async () => {}),
      onSetWatch: vi.fn(async () => {}),
      onSetApprovals: vi.fn(async (_allow: Partial<Record<PlayRiskyKind, boolean>>) => {}),
      onClose: vi.fn(),
      ...over,
    };
    render(<PlayProjectsPane {...props} />);
    return props;
  };

  it("lists projects by name; one opens in place to edit, and each re-reads or goes", async () => {
    const props = pane();
    const region = screen.getByRole("region", { name: "#crew's space" });
    expect(within(region).getByText(/Kapitan sends each job/)).toBeTruthy();
    expect(within(region).getByText("Reading…")).toBeTruthy();
    // Names over a description's first line, never whole paths (the path is the row's tooltip).
    expect(within(region).queryByText("/work/yaatuber")).toBeNull();
    expect(within(region).getByText("A video editor for YouTubers.")).toBeTruthy();
    expect(within(region).queryByLabelText("About yaatuber")).toBeNull();
    fireEvent.click(within(region).getByRole("button", { name: /^yaatuber/ }));
    const about = within(region).getByLabelText("About yaatuber") as HTMLTextAreaElement;
    fireEvent.change(about, { target: { value: "A video editor. " } });
    fireEvent.click(within(region).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(props.onSetAbout).toHaveBeenCalledWith("/work/yaatuber", "A video editor."),
    );
    // Saved: it closes again.
    await waitFor(() => expect(within(region).queryByLabelText("About yaatuber")).toBeNull());
    fireEvent.click(within(region).getByRole("button", { name: "Read yaatuber again" }));
    expect(props.onRefresh).toHaveBeenCalledWith("/work/yaatuber");
    const remove = within(region).getByRole("button", { name: "Remove site" }) as HTMLButtonElement;
    await waitFor(() => expect(remove.disabled).toBe(false));
    fireEvent.click(remove);
    await waitFor(() => expect(props.onRemove).toHaveBeenCalledWith("/work/site"));
    fireEvent.click(within(region).getByRole("button", { name: "Add" }));
    await waitFor(() => expect(props.onAdd).toHaveBeenCalled());
  });

  it("turns one project's watchers on or off, or every project's from the All row", async () => {
    const props = pane({
      channel: { ...crew, projectWatch: { "/work/site": { ci: true, pr: false } } },
    });
    const pressed = (name: string) => {
      const toggle = screen.getByRole("switch", { name });
      return toggle.hasAttribute("data-mixed") ? "mixed" : toggle.getAttribute("aria-checked");
    };
    expect(pressed("Watch PRs in yaatuber")).toBe("true");
    expect(pressed("Watch PRs in site")).toBe("false");
    expect(pressed("Watch PRs in all projects")).toBe("mixed");
    expect(pressed("Watch CI in all projects")).toBe("true");
    fireEvent.click(screen.getByRole("switch", { name: "Watch CI in yaatuber" }));
    expect(props.onSetWatch).toHaveBeenLastCalledWith("/work/yaatuber", { ci: false });
    // It shows at once, before the channel updates.
    expect(pressed("Watch CI in yaatuber")).toBe("false");
    expect(pressed("Watch CI in all projects")).toBe("mixed");
    // Mixed: pressing it turns the watcher on for every project.
    fireEvent.click(screen.getByRole("switch", { name: "Watch PRs in all projects" }));
    expect(props.onSetWatch).toHaveBeenLastCalledWith(null, { pr: true });
    expect(pressed("Watch PRs in site")).toBe("true");
    expect(pressed("Watch PRs in all projects")).toBe("true");
    await waitFor(() => expect(props.onSetWatch).toHaveBeenCalledTimes(2));
  });

  it("lets each kind of risky step ask first or go ahead, at once", async () => {
    const props = pane({ channel: { ...crew, allowSteps: ["install"] } });
    openApprovals();
    const group = screen.getByRole("group", { name: "Approvals in #crew" });
    const asks = (name: string) =>
      within(group).getByRole("switch", { name }).getAttribute("aria-checked");
    expect(within(group).getAllByRole("switch")).toHaveLength(6);
    expect(asks("Ask before pushes")).toBe("true");
    expect(asks("Ask before installs")).toBe("false");
    fireEvent.click(within(group).getByRole("switch", { name: "Ask before pushes" }));
    expect(props.onSetApprovals).toHaveBeenLastCalledWith({ push: true });
    expect(asks("Ask before pushes")).toBe("false");
    fireEvent.click(within(group).getByRole("switch", { name: "Ask before installs" }));
    expect(props.onSetApprovals).toHaveBeenLastCalledWith({ install: false });
    expect(asks("Ask before installs")).toBe("true");
    await waitFor(() => expect(props.onSetApprovals).toHaveBeenCalledTimes(2));
  });

  it("shows every step asking when an older sidecar sends no approvals", () => {
    const { allowSteps: _gone, ...older } = crew;
    pane({ channel: older as typeof crew });
    openApprovals();
    const group = screen.getByRole("group", { name: "Approvals in #crew" });
    for (const s of within(group).getAllByRole("switch")) {
      expect(s.getAttribute("aria-checked")).toBe("true");
    }
  });

  it("puts an approval switch back and says why when saving fails", async () => {
    const onSetApprovals = vi.fn(async () => {
      throw new Error("Unknown channel");
    });
    pane({ onSetApprovals });
    openApprovals();
    fireEvent.click(screen.getByRole("switch", { name: "Ask before merges" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Unknown channel");
    expect(
      screen.getByRole("switch", { name: "Ask before merges" }).getAttribute("aria-checked"),
    ).toBe("true");
  });

  it("shows no All row with one project, and says why a watcher change failed", async () => {
    const onSetWatch = vi.fn(async () => {
      throw new Error("Not one of its projects");
    });
    pane({ channel: { ...crew, folders: ["/work/site"] }, onSetWatch });
    expect(screen.queryByRole("group", { name: "Watchers for all projects" })).toBeNull();
    fireEvent.click(screen.getByRole("switch", { name: "Watch CI in site" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Not one of its projects");
    // The switch goes back to what's saved.
    expect(
      screen.getByRole("switch", { name: "Watch CI in site" }).getAttribute("aria-checked"),
    ).toBe("true");
  });

  it("opens a description at its top, not scrolled to its end", () => {
    // jsdom has no layout, so watch the caret being put back at the start.
    const caret = vi.spyOn(HTMLTextAreaElement.prototype, "setSelectionRange");
    pane();
    fireEvent.click(screen.getByRole("button", { name: /^yaatuber/ }));
    const about = screen.getByLabelText("About yaatuber") as HTMLTextAreaElement;
    expect(caret).toHaveBeenCalledWith(0, 0);
    expect(about.scrollTop).toBe(0);
    // Typing doesn't send it back to the top.
    caret.mockClear();
    fireEvent.change(about, { target: { value: "More words" } });
    expect(caret).not.toHaveBeenCalled();
  });

  it("heads with tabs, then a tools row naming the channel", () => {
    pane();
    const region = screen.getByRole("region", { name: "#crew's space" });
    const tabs = screen.getByRole("tablist", { name: "Space" });
    expect(tabs.closest(".open-tabs .sp-tabs")).toBeTruthy();
    const tools = within(region).getByRole("toolbar", { name: "Space" }).closest(".sp-tools")!;
    expect(tools.querySelector(".sp-meta")?.textContent).toBe("#crew");
    expect(tabs.compareDocumentPosition(tools) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    for (const t of within(tabs).getAllByRole("tab")) expect(t.getAttribute("title")).toBeTruthy();
  });

  it("puts its tools in the title row when that runs across the window, as Map does", () => {
    const host = document.createElement("div");
    document.body.append(host);
    pane({ toolsHost: host });
    expect(host.querySelector('[role="toolbar"][aria-label="Space"]')).toBeTruthy();
    expect(within(host).getByRole("button", { name: "Add" })).toBeTruthy();
    // The tabs stay at the top of the pane.
    expect(within(host).queryByRole("tab")).toBeNull();
    expect(screen.getByRole("tablist", { name: "Space" })).toBeTruthy();
    cleanup();
    // Hidden, nothing of it stays in the title row.
    pane({ toolsHost: host, open: false });
    expect(host.childElementCount).toBe(0);
    host.remove();
  });

  it("offers Add projects when empty, says why a change failed, and the panel key closes it", async () => {
    const onAdd = vi.fn(async () => {
      throw new Error("not a folder");
    });
    const props = pane({
      channel: { ...crew, folders: [], about: {}, reading: [] },
      onAdd,
    });
    fireEvent.click(screen.getByRole("button", { name: "Add projects" }));
    expect((await screen.findByRole("alert")).textContent).toBe("not a folder");
    const close = screen.getByRole("button", { name: "Close the space" });
    expect(close.getAttribute("title")).toBe("Hide panel");
    fireEvent.click(close);
    expect(props.onClose).toHaveBeenCalled();
  });

  it("shows projects, memory and approvals in tabs, with Add only on Projects", () => {
    pane();
    const tab = (name: string) => screen.getByRole("tab", { name: new RegExp(`^${name}`) });
    expect(tab("Projects").getAttribute("aria-selected")).toBe("true");
    expect(tab("Projects").textContent).toBe("Projects2");
    expect(screen.getByRole("list", { name: "Projects" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add" })).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Approvals in #crew" })).toBeNull();
    fireEvent.click(tab("Memory"));
    expect(tab("Memory").getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("region", { name: "#crew's memory" })).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Projects" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Add" })).toBeNull();
    expect(screen.queryByRole("tab", { name: "Approvals" })).toBeNull();
    openApprovals();
    expect(screen.getByRole("group", { name: "Approvals in #crew" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "#crew's memory" })).toBeNull();
    expect(screen.getByRole("tabpanel").getAttribute("aria-labelledby")).toBe(tab("Approvals").id);
  });

  it("goes back to the chat on Esc when it lies over it", () => {
    const props = pane({ overlay: true });
    fireEvent.keyDown(window, { key: "Escape" });
    expect(props.onClose).toHaveBeenCalled();
  });
});
