// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AgentState, BackgroundTask } from "./agent";
import type { FixAllBadge } from "./fix-all";
import type { DeckPanelId } from "./Deck";
import { useState } from "react";

mockWindows("main");
mockIPC(() => new Promise(() => {}));
const { Deck } = await import("./Deck");
const agent = await import("./agent");

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const state = {
  cwd: "/Users/me/gg-coder",
  gitBranch: "main",
  gitDirtyFileCount: 2,
  model: "m",
  provider: "anthropic",
} as unknown as AgentState;

const props = {
  state,
  hydrated: true,
  showGit: true,
  panel: null,
  onPanelChange: () => {},
  composer: <textarea aria-label="Message" />,
  menu: null,
  running: false,
  context: { tokens: 24_000, window: 200_000 },
  models: [],
  modelsFailed: false,
  onSelectModel: () => {},
  second: null,
  tasks: [],
  schedules: [],
  onStopSchedule: () => {},
  tools: {},
};

describe("Deck", () => {
  it("holds the message box in the field and the readouts in a footer below it", () => {
    const { container } = render(<Deck {...props} />);
    const field = container.querySelector(".deck-box");
    const footer = container.querySelector(".deck-rail");
    expect(field?.contains(screen.getByRole("textbox", { name: "Message" }))).toBe(true);
    expect(field?.contains(footer)).toBe(false);
    expect(footer?.previousElementSibling).toBe(field);
  });

  it("ends the footer with the context ring after the model key, with no Usage key", () => {
    const { container, rerender } = render(<Deck {...props} />);
    const ring = screen.getByRole("meter", { name: "Context" });
    expect(ring.getAttribute("aria-valuenow")).toBe("12");
    const footer = container.querySelector(".deck-rail");
    expect(footer?.lastElementChild).toBe(ring);
    expect(ring.previousElementSibling?.classList.contains("model-key")).toBe(true);
    expect(screen.queryByRole("button", { name: /Usage/ })).toBeNull();
    rerender(<Deck {...props} context={null} />);
    expect(screen.queryByRole("meter", { name: "Context" })).toBeNull();
  });

  it("reads project › branch on the key that opens the side panel's Git tab", () => {
    const onPanelChange = vi.fn();
    const onOpenGit = vi.fn();
    const { rerender } = render(
      <Deck {...props} onPanelChange={onPanelChange} onOpenGit={onOpenGit} />,
    );
    const key = screen.getByRole("button", {
      name: /^Project gg-coder, branch main, 2 uncommitted/,
    });
    expect(key.textContent).toBe("gg-coder›main");
    expect(key.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(key);
    expect(onOpenGit).toHaveBeenCalledOnce();
    // Git opens the side panel, not a deck popover.
    expect(onPanelChange).not.toHaveBeenCalled();
    rerender(<Deck {...props} onPanelChange={onPanelChange} onOpenGit={onOpenGit} gitOpen />);
    expect(key.getAttribute("aria-expanded")).toBe("true");
    expect(key.getAttribute("aria-controls")).toBe("git-pane");
  });

  it("has no branch key where Git can't open", () => {
    render(<Deck {...props} />);
    expect(screen.queryByRole("button", { name: /branch main/ })).toBeNull();
  });

  it("shows a Fix all run as a footer key that opens its panel", () => {
    const onOpenFixes = vi.fn();
    const badge = {
      status: "running",
      tone: "busy",
      text: "1/3",
      progress: 1 / 3,
      setAside: 0,
      finished: false,
      word: "Checking…",
      title: "Fix all",
    } as FixAllBadge;
    render(<Deck {...props} fixes={badge} onOpenFixes={onOpenFixes} />);
    fireEvent.click(screen.getByRole("button", { name: /^Fixes, 1\/3, Checking…/ }));
    expect(onOpenFixes).toHaveBeenCalled();
  });
});

describe("Deck — background tasks", () => {
  const now = Date.now();
  const task = (id: string, command: string, exitCode: number | null): BackgroundTask => ({
    id,
    pid: 1,
    command,
    startedAt: now - 65_000,
    exitCode,
  });
  const dev = task("dev", "npm run dev", null);
  const rows = (): (string | null)[] =>
    [...document.querySelectorAll(".bg-tasks .deck-row")].map((row) => row.textContent);

  it("counts what is running on a key under the message box, which opens the list", () => {
    const onPanelChange = vi.fn();
    const { rerender } = render(
      <Deck {...props} tasks={[dev, task("b", "pnpm build", 0)]} onPanelChange={onPanelChange} />,
    );
    const key = screen.getByRole("button", { name: "1 background task running" });
    expect(key.textContent).toBe("1");
    expect(document.querySelector(".deck-rail")?.contains(key)).toBe(true);
    fireEvent.click(key);
    expect(onPanelChange).toHaveBeenCalledWith("bg");
    // Nothing running: no key.
    rerender(<Deck {...props} tasks={[task("b", "pnpm build", 0)]} />);
    expect(screen.queryByRole("button", { name: /background task/ })).toBeNull();
  });

  it("switches from background tasks to More on one click without starting an exit first", () => {
    const onPanelChange = vi.fn();
    render(
      <Deck
        {...props}
        panel="bg"
        tasks={[dev]}
        menu={<button>Notes</button>}
        onPanelChange={onPanelChange}
      />,
    );
    const more = screen.getByRole("button", { name: "More" });
    fireEvent.pointerDown(more);
    expect(onPanelChange).not.toHaveBeenCalled();
    fireEvent.click(more);
    expect(onPanelChange).toHaveBeenCalledExactlyOnceWith("more");
  });

  it("lists running tasks first, each with its tool's icon and its state", () => {
    vi.spyOn(Date, "now").mockReturnValue(now);
    render(
      <Deck
        {...props}
        panel="bg"
        tasks={[
          task("b", "pnpm build", 0),
          task("t", "cargo test", 101),
          dev,
          task("w", "tail -f server.log", null),
        ]}
      />,
    );
    const panel = screen.getByRole("dialog", { name: "Background tasks" });
    expect(panel.matches(".floating-surface > .pop-panel")).toBe(true);
    expect(panel.closest(".deck")).toBeNull();
    expect(
      screen.getByRole("textbox", { name: "Message" }).closest("[inert], [data-away]"),
    ).toBeNull();
    expect(panel.textContent).toContain("2 running \u00b7 1 finished \u00b7 1 failed");
    expect(rows()).toEqual([
      "npm run dev1:05Stop",
      "tail -f server.log1:05Stop",
      "pnpm buildFinished",
      "cargo testExit 101",
    ]);
    const list = [...document.querySelectorAll(".bg-tasks .deck-row")];
    expect(list.map((row) => row.getAttribute("data-state"))).toEqual([
      "running",
      "running",
      "finished",
      "failed",
    ]);
    // A known tool wears its file icon; anything else the terminal.
    expect(list[0]?.querySelector(".row-icon svg.file-icon")).not.toBeNull();
    expect(list[1]?.querySelector('.row-icon svg[data-icon="term"]')).not.toBeNull();
    expect(list[3]?.querySelector(".row-end")?.classList.contains("bad")).toBe(true);
  });

  it("offers Stop all in the panel's head only when more than one is running", () => {
    const kill = vi.spyOn(agent, "killTask").mockResolvedValue({ ok: true, message: null });
    const { rerender } = render(<Deck {...props} panel="bg" tasks={[dev]} />);
    expect(screen.queryByRole("button", { name: "Stop all" })).toBeNull();
    rerender(<Deck {...props} panel="bg" tasks={[dev, task("w", "pnpm watch", null)]} />);
    const all = screen.getByRole("button", { name: "Stop all" });
    expect(all.closest(".tool-head")).not.toBeNull();
    fireEvent.click(all);
    expect(kill.mock.calls.map(([id]) => id)).toEqual(["dev", "w"]);
  });

  it("goes back to the message box when Stop ends the last running task", async () => {
    const kill = vi.spyOn(agent, "killTask").mockResolvedValue({ ok: true, message: null });
    const onPanelChange = vi.fn();
    const built = task("b", "pnpm build", 0);
    const { rerender } = render(
      <Deck {...props} panel="bg" tasks={[dev, built]} onPanelChange={onPanelChange} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Stop npm run dev" }));
    expect(kill).toHaveBeenCalledWith("dev");
    expect(onPanelChange).not.toHaveBeenCalled();
    rerender(
      <Deck
        {...props}
        panel="bg"
        tasks={[{ ...dev, exitCode: 143 }, built]}
        onPanelChange={onPanelChange}
      />,
    );
    await waitFor(() => expect(onPanelChange).toHaveBeenCalledWith(null));
    // It was stopped, not broken.
    expect(rows()).toContain("npm run devStopped");
    expect(document.querySelector('.deck-row[data-state="failed"]')).toBeNull();
  });

  it("stays open when the last task ends by itself, so its result can be read", () => {
    const onPanelChange = vi.fn();
    const { rerender } = render(
      <Deck {...props} panel="bg" tasks={[dev]} onPanelChange={onPanelChange} />,
    );
    rerender(
      <Deck
        {...props}
        panel="bg"
        tasks={[{ ...dev, id: "dev2", exitCode: 1 }]}
        onPanelChange={onPanelChange}
      />,
    );
    expect(onPanelChange).not.toHaveBeenCalled();
    expect(rows()).toEqual(["npm run devExit 1"]);
  });
});

describe("Deck — Tools and More", () => {
  const switches = (
    <button role="switch" aria-checked="false">
      Autopilot
    </button>
  );
  const withTools = { ...props, menu: <button>Notes</button>, switches };

  it("floats both menus from the rail and keeps the draft live while switching", () => {
    const onPanelChange = vi.fn();
    const { rerender } = render(<Deck {...withTools} onPanelChange={onPanelChange} />);
    const message = screen.getByRole("textbox", { name: "Message" });
    fireEvent.change(message, { target: { value: "Unsent" } });
    const key = screen.getByRole("button", { name: "Tools" });
    const more = screen.getByRole("button", { name: "More" });
    expect(key.nextElementSibling).toBe(more);
    fireEvent.click(key);
    expect(onPanelChange).toHaveBeenCalledWith("switches");
    rerender(<Deck {...withTools} panel="switches" onPanelChange={onPanelChange} />);
    expect(key.getAttribute("aria-expanded")).toBe("true");
    const tools = screen.getByRole("dialog", { name: "Tools" });
    expect(tools.classList.contains("tools-pop")).toBe(true);
    expect(tools.closest(".deck")).toBeNull();
    expect(tools.contains(screen.getByRole("switch", { name: "Autopilot" }))).toBe(true);
    expect(document.activeElement).toBe(screen.getByRole("switch"));
    expect(message.closest("[data-away], [inert]")).toBeNull();
    onPanelChange.mockClear();
    fireEvent.pointerDown(more);
    expect(onPanelChange).not.toHaveBeenCalled();
    fireEvent.click(more);
    expect(onPanelChange).toHaveBeenLastCalledWith("more");
    rerender(<Deck {...withTools} panel="more" onPanelChange={onPanelChange} />);
    expect(screen.queryByRole("dialog", { name: "Tools" })).toBeNull();
    const actions = screen.getByRole("dialog", { name: "More" });
    expect(actions).toBe(tools);
    expect(actions.closest(".deck")).toBeNull();
    expect(actions.contains(screen.getByRole("button", { name: "Notes" }))).toBe(true);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Notes" }));
    expect(document.querySelector(".deck-panel-host")).toBeNull();
    expect(message.closest("[data-away], [inert]")).toBeNull();
    fireEvent.keyDown(actions, { key: "Escape" });
    expect(onPanelChange).toHaveBeenLastCalledWith(null);
    rerender(<Deck {...withTools} onPanelChange={onPanelChange} />);
    expect(document.activeElement).toBe(more);
    expect(message.closest("[inert]")).toBeNull();
    expect(screen.getByDisplayValue("Unsent")).toBe(message);
  });

  it.each(["switches", "more"] as const)(
    "closes %s on Escape and outside presses, not inside presses",
    (panel) => {
      const onPanelChange = vi.fn();
      render(<Deck {...withTools} panel={panel} onPanelChange={onPanelChange} />);
      const control =
        panel === "switches"
          ? screen.getByRole("switch")
          : screen.getByRole("button", { name: "Notes" });
      fireEvent.pointerDown(control);
      expect(onPanelChange).not.toHaveBeenCalled();
      fireEvent.keyDown(control, { key: "Escape" });
      expect(onPanelChange).toHaveBeenLastCalledWith(null);
      onPanelChange.mockClear();
      fireEvent.pointerDown(screen.getByRole("textbox", { name: "Message" }));
      expect(onPanelChange).toHaveBeenCalledWith(null);
    },
  );

  it.each(["notes", "todo", "checklist", "brain", "folders", "goal", "preview", "radio"] as const)(
    "opens %s from More without replacing the draft and returns to the keyboard opener",
    (id) => {
      function Workspace(): React.ReactElement {
        const [panel, setPanel] = useState<DeckPanelId | null>(null);
        return (
          <Deck
            {...props}
            panel={panel}
            onPanelChange={setPanel}
            menu={<button onClick={() => setPanel(id)}>Open tool</button>}
            tools={{ [id]: { title: id, body: <textarea aria-label="Tool field" /> } }}
          />
        );
      }
      render(<Workspace />);
      const draft = screen.getByRole("textbox", { name: "Message" });
      fireEvent.change(draft, { target: { value: "Unsaved draft" } });
      const more = screen.getByRole("button", { name: "More" });
      fireEvent.click(more);
      fireEvent.click(screen.getByRole("button", { name: "Open tool" }));
      const panel = screen.getByRole("dialog");
      expect(panel.matches(".floating-surface > .pop-panel.deck-pop")).toBe(true);
      expect(panel.closest(".deck")).toBeNull();
      expect(panel.getAttribute("data-panel")).toBe(id);
      expect(document.activeElement).toBe(
        id === "radio" ? panel : screen.getByLabelText("Tool field"),
      );
      expect(screen.getByDisplayValue("Unsaved draft")).toBe(draft);
      expect(draft.closest("[data-away], [inert]")).toBeNull();
      fireEvent.pointerDown(panel);
      fireEvent.keyDown(panel, { key: "Escape", isComposing: true });
      expect(screen.getByRole("dialog")).toBe(panel);
      fireEvent.keyDown(panel, { key: "Escape" });
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(document.activeElement).toBe(more);
    },
  );

  it("closes a floating tool on outside press or composer Escape without cancelling a run", () => {
    const onPanelChange = vi.fn();
    const onKeyDown = vi.fn();
    render(
      <Deck
        {...withTools}
        panel="todo"
        running
        tools={{ todo: { title: "Tasks", body: "List" } }}
        composer={<textarea aria-label="Message" onKeyDown={onKeyDown} />}
        onPanelChange={onPanelChange}
      />,
    );
    const message = screen.getByLabelText("Message");
    fireEvent.keyDown(message, { key: "Escape" });
    expect(onKeyDown).not.toHaveBeenCalled();
    expect(onPanelChange).toHaveBeenCalledExactlyOnceWith(null);
    onPanelChange.mockClear();
    fireEvent.pointerDown(message);
    expect(onPanelChange).toHaveBeenCalledExactlyOnceWith(null);
  });

  it("lets the keyboard reach stations and browse before choosing one", async () => {
    vi.spyOn(agent, "getRadioState").mockResolvedValue({
      current: null,
      volume: 50,
      stations: ["First", "Second"].map((id) => ({ id, name: id, description: "", url: "" })),
    });
    render(<Deck {...withTools} panel="radio" />);
    const first = await screen.findByRole("option", { name: "First" });
    const second = screen.getByRole("option", { name: "Second" });
    expect(first.tabIndex).toBe(0);
    first.focus();
    fireEvent.keyDown(first, { key: "ArrowDown" });
    expect(document.activeElement).toBe(second);
    expect(first.getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(second, { key: "Enter" });
    expect(second.getAttribute("aria-selected")).toBe("true");
    expect(second.tabIndex).toBe(0);
  });

  it("stays off the rail where there are no switches", () => {
    render(<Deck {...props} menu={<button>Notes</button>} />);
    expect(screen.queryByRole("button", { name: "Tools" })).toBeNull();
  });
});

describe("Deck — the model picker", () => {
  const levelled = {
    ...state,
    supportedThinkingLevels: ["low", "high"],
    thinkingLevel: "high",
  } as unknown as AgentState;
  const models = [{ id: "m", name: "Claude Opus 5.5", provider: "anthropic" }];

  it("floats from its key and leaves the message box live", () => {
    render(<Deck {...props} state={levelled} models={models} panel="model" />);
    const pop = screen.getByRole("dialog", { name: "Model and thinking" });
    expect(pop.classList.contains("pop-panel")).toBe(true);
    // Portaled out of the deck, not in the message box's place.
    expect(document.querySelector(".deck")?.contains(pop)).toBe(false);
    expect(document.querySelector(".deck-panel-host")).toBeNull();
    const message = screen.getByRole("textbox", { name: "Message" });
    expect(message.closest("[inert]")).toBeNull();
    expect(message.closest("[data-away]")).toBeNull();
    // Opens folded, on the current model.
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /Show all models/ }));
    expect(screen.getByRole("slider", { name: "Reasoning" })).toBeTruthy();
  });

  it("closes on Escape and on a press outside it", () => {
    const onPanelChange = vi.fn();
    render(
      <Deck
        {...props}
        state={levelled}
        models={models}
        panel="model"
        onPanelChange={onPanelChange}
      />,
    );
    fireEvent.keyDown(screen.getByRole("button", { name: /Show all models/ }), { key: "Escape" });
    expect(onPanelChange).toHaveBeenLastCalledWith(null);
    onPanelChange.mockClear();
    fireEvent.pointerDown(screen.getByRole("textbox", { name: "Message" }));
    expect(onPanelChange).toHaveBeenCalledWith(null);
  });

  it("hands focus back to the key it was opened from by keyboard", () => {
    function Host(): React.ReactElement {
      const [panel, setPanel] = useState<DeckPanelId | null>(null);
      return (
        <Deck {...props} state={levelled} models={models} panel={panel} onPanelChange={setPanel} />
      );
    }
    render(<Host />);
    const key = screen.getByRole("button", { name: /^Model Claude Opus 5\.5/ });
    const focus = HTMLElement.prototype.focus;
    vi.spyOn(HTMLElement.prototype, "focus").mockImplementation(function (
      this: HTMLElement,
      options,
    ) {
      if (this.closest<HTMLElement>(".pop-panel")?.style.visibility !== "hidden")
        focus.call(this, options);
    });
    // A keyboard click has no click count.
    fireEvent.click(key, { detail: 0 });
    expect(key.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /Show all models/ }));
    fireEvent.keyDown(screen.getByRole("button", { name: /Show all models/ }), { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Model and thinking" })).toBeNull();
    expect(document.activeElement).toBe(key);
  });
});

describe("Deck — the model key", () => {
  it("holds the model key in place across a cold selection without showing stale values", () => {
    const { container, rerender } = render(<Deck {...props} />);
    const key = container.querySelector<HTMLElement>(".model-key")!;
    const mark = key.querySelector(".pmark")!;
    const ring = screen.getByRole("meter", { name: "Context" });
    vi.spyOn(key, "getBoundingClientRect").mockReturnValue(new DOMRect(100, 0, 140, 24));
    vi.spyOn(ring, "getBoundingClientRect").mockReturnValue(new DOMRect(244, 0, 12, 12));
    rerender(<Deck {...props} models={[{ id: "m", provider: "anthropic", name: "Live model" }]} />);
    rerender(<Deck {...props} state={null} hydrated={false} context={null} />);
    expect(key.style.width).toBe("140px");
    expect(key.style.marginInlineEnd).toBe("16px");
    expect(key.textContent).toBe("Model");
    expect(key.querySelector(".pmark")).toBe(mark);
    expect(ring.isConnected).toBe(false);
    rerender(<Deck {...props} />);
    expect(key.style.width).toBe("");
    expect(key.style.marginInlineEnd).toBe("");
    expect(key.querySelector(".pmark")).toBe(mark);
  });

  it("shows the reasoning level as a gauge and a word in its colour", () => {
    const levelled = {
      ...state,
      supportedThinkingLevels: ["low", "medium", "high", "max"],
      thinkingLevel: "high",
    } as unknown as AgentState;
    render(<Deck {...props} state={levelled} />);
    const key = screen.getByRole("button", { name: /thinking High\. Change$/ });
    expect(key.getAttribute("data-think")).toBe("high");
    expect(key.querySelector(".model-gauge")?.textContent).toBe("▓▓░");
    expect(key.querySelector(".model-effort")?.textContent).toBe("High");
  });
});
