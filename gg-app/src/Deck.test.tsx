// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AgentState } from "./agent";
import type { FixAllBadge } from "./fix-all";

mockWindows("main");
mockIPC(() => new Promise(() => {}));
const { Deck } = await import("./Deck");

afterEach(cleanup);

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
  contextPct: 12,
  models: [],
  modelsFailed: false,
  onSelectModel: () => {},
  second: null,
  tasks: [],
  schedules: [],
  onStopSchedule: () => {},
  usageExtras: null,
  progress: null,
  trophies: null,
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
    // Git is no longer a panel in the message box's place.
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
