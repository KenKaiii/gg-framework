// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { setProviderVisible } from "./provider-visibility";
import { ModelPanel, type SecondAgent } from "./ModelPanel";
import { authStatus, openUrl, type AgentState, type AuthProvider, type ModelOption } from "./agent";

vi.mock("./agent", () => ({
  setThinkingLevel: vi.fn(() => Promise.resolve()),
  authStatus: vi.fn(() => Promise.resolve([])),
  openUrl: vi.fn(() => Promise.resolve()),
}));

// jsdom has no layout, so no `scrollIntoView` (same stub as Dropdown.test.tsx).
beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

const MODELS: ModelOption[] = [
  { id: "claude-fable-5-2", name: "Claude Fable 5.2", provider: "anthropic" },
  {
    id: "claude-fable-5-2-fast",
    name: "Claude Fable 5.2 Fast",
    provider: "anthropic",
    billing: {
      label: "bills usage credits",
      detail: "Fast mode bills your Claude usage credits from the first token.",
      paid: true,
      standardModel: "claude-fable-5-2",
    },
  },
];

const STATE = { provider: "anthropic", model: "claude-fable-5-2" } as AgentState;

function renderPanel(second: SecondAgent | null = null) {
  const onSelectModel = vi.fn();
  const onClose = vi.fn();
  render(
    <ModelPanel
      state={STATE}
      models={MODELS}
      modelsFailed={false}
      running={false}
      onSelectModel={onSelectModel}
      second={second}
      onClose={onClose}
    />,
  );
  return { onSelectModel, onClose };
}

function option(name: RegExp): HTMLElement {
  return screen.getByRole("option", { name });
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it.each([false, true])(
  "waits for the active model before offering reasoning choices (failed: %s)",
  (modelsFailed) => {
    render(
      <ModelPanel
        state={{
          ...STATE,
          model: "claude-sonnet-5-6",
          thinkingLevel: "medium",
          supportedThinkingLevels: ["low", "medium"],
        }}
        models={modelsFailed ? MODELS : []}
        modelsFailed={modelsFailed}
        running={false}
        onSelectModel={vi.fn()}
        second={null}
        onClose={vi.fn()}
      />,
    );
    expect(screen.queryByRole("slider")).toBeNull();
  },
);

it("starts the 5.6 reasoning slider at Low, not Off", () => {
  const model = {
    id: "claude-sonnet-5-6",
    name: "Claude Sonnet 5.6",
    provider: "anthropic",
    requiresThinking: true,
  };
  render(
    <ModelPanel
      state={{
        ...STATE,
        model: model.id,
        thinkingLevel: "medium",
        supportedThinkingLevels: ["low", "medium", "high", "xhigh", "max"],
      }}
      models={[model]}
      modelsFailed={false}
      running={false}
      onSelectModel={vi.fn()}
      second={null}
      onClose={vi.fn()}
    />,
  );
  const slider = screen.getByRole("slider");
  expect(slider.getAttribute("aria-valuemax")).toBe("4");
  expect(slider.getAttribute("aria-valuetext")).toBe("Medium");
  fireEvent.keyDown(slider, { key: "Home" });
  expect(slider.getAttribute("aria-valuetext")).toBe("Low");
  fireEvent.keyDown(slider, { key: "End" });
  expect(slider.getAttribute("aria-valuetext")).toBe("Max");
});

describe("ModelPanel — a model that spends real money", () => {
  it("asks first, with Cancel as the default, and never switches on its own", () => {
    const { onSelectModel, onClose } = renderPanel();
    fireEvent.click(option(/Claude Fable 5\.2 Fast/));

    expect(onSelectModel).not.toHaveBeenCalled();
    expect(screen.getByText("Claude Fable 5.2 Fast spends real money.")).toBeTruthy();
    // Names what sessions fall back to, not a Claude-only "standard speed".
    expect(screen.getByText(/go back to Claude Fable 5\.2, and Ken/)).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Cancel" }));

    // Enter on the focused default answer backs out instead of paying.
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onSelectModel).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByText("Claude Fable 5.2 Fast spends real money.")).toBeNull();
  });

  it("backs out on Escape", () => {
    const { onSelectModel } = renderPanel();
    fireEvent.click(option(/Claude Fable 5\.2 Fast/));
    fireEvent.keyDown(screen.getByRole("button", { name: "Cancel" }), { key: "Escape" });
    expect(onSelectModel).not.toHaveBeenCalled();
    expect(screen.queryByText("Claude Fable 5.2 Fast spends real money.")).toBeNull();
  });

  it("switches only after the explicit yes, and says so on the request", () => {
    const { onSelectModel, onClose } = renderPanel();
    fireEvent.click(option(/Claude Fable 5\.2 Fast/));
    fireEvent.click(screen.getByRole("button", { name: "Use it and pay" }));
    expect(onSelectModel).toHaveBeenCalledWith("claude-fable-5-2-fast", { confirmPaid: true });
    expect(onClose).toHaveBeenCalled();
  });

  it("switches a standard model straight away, with no confirmation", () => {
    const { onSelectModel } = renderPanel();
    fireEvent.click(option(/^Claude Fable 5\.2(?! Fast)/));
    expect(screen.queryByText(/spends real money/)).toBeNull();
    expect(onSelectModel).toHaveBeenCalledWith("claude-fable-5-2");
  });

  it("keeps it off Ken, who runs unwatched", () => {
    const onSelect = vi.fn();
    renderPanel({
      name: "Ken",
      followLabel: "GG",
      model: "claude-fable-5-2",
      following: true,
      disabled: false,
      onSelect,
    });
    fireEvent.click(screen.getByRole("radio", { name: /^Ken/ }));
    const paid = option(/Claude Fable 5\.2 Fast/);
    expect(paid.getAttribute("aria-disabled")).toBe("true");
    expect(paid.textContent).toContain("main chat only");
    fireEvent.click(paid);
    expect(onSelect).not.toHaveBeenCalled();
  });
});

describe("ModelPanel — ChatGPT plan", () => {
  function renderOpenAI() {
    render(
      <ModelPanel
        state={{ provider: "openai", model: "gpt-6.2-sol" } as AgentState}
        models={[{ id: "gpt-6.2-sol", name: "GPT-6.2 Sol", provider: "openai" }]}
        modelsFailed={false}
        running={false}
        onSelectModel={vi.fn()}
        second={null}
        onClose={vi.fn()}
      />,
    );
  }

  it("says when requests use the ChatGPT plan, with a Manage usage link", async () => {
    vi.mocked(authStatus).mockResolvedValue([
      { value: "openai", activeMethod: "oauth" } as AuthProvider,
    ]);
    renderOpenAI();
    const link = await screen.findByRole("link", { name: "Manage usage" });
    expect(screen.getByText(/Using ChatGPT plan/)).toBeDefined();
    fireEvent.click(link);
    expect(openUrl).toHaveBeenCalledWith("https://chatgpt.com/settings/usage");
  });

  it("says nothing on an OpenAI API key", async () => {
    vi.mocked(authStatus).mockResolvedValue([
      { value: "openai", activeMethod: "apikey" } as AuthProvider,
    ]);
    renderOpenAI();
    await act(async () => {});
    expect(screen.queryByText(/Using ChatGPT plan/)).toBeNull();
  });

  it("never reads auth status for other providers", () => {
    renderPanel();
    expect(authStatus).not.toHaveBeenCalled();
  });
});

describe("ModelPanel — models the user's plan or keys can't run", () => {
  it("shows why and won't switch to them", () => {
    const onSelectModel = vi.fn();
    render(
      <ModelPanel
        state={{ provider: "openai", model: "gpt-6-luna" } as AgentState}
        models={[
          { id: "gpt-6-luna", name: "GPT-6 Luna", provider: "openai" },
          {
            id: "gpt-6.2-sol",
            name: "GPT-6.2 Sol",
            provider: "openai",
            unavailable: "Not in your ChatGPT plan",
          },
        ]}
        modelsFailed={false}
        running={false}
        onSelectModel={onSelectModel}
        second={null}
        onClose={vi.fn()}
      />,
    );
    const sol = option(/GPT-6\.2 Sol/);
    expect(sol.textContent).toContain("Not in your ChatGPT plan");
    expect(sol.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(sol);
    expect(onSelectModel).not.toHaveBeenCalled();
  });
});

describe("ModelPanel — compact (the floating picker)", () => {
  const LEVELLED = {
    ...STATE,
    supportedThinkingLevels: ["low", "medium", "high"],
    thinkingLevel: "medium",
  } as AgentState;

  function renderCompact(state: AgentState = LEVELLED) {
    const onSelectModel = vi.fn();
    const onClose = vi.fn();
    render(
      <ModelPanel
        state={state}
        models={MODELS}
        modelsFailed={false}
        running={false}
        onSelectModel={onSelectModel}
        second={null}
        onClose={onClose}
        compact
      />,
    );
    return { onSelectModel, onClose };
  }

  function current(): HTMLElement {
    return screen.getByRole("button", { name: /Show all models/ });
  }

  it("opens folded to the current model and Reasoning, focused on the model", () => {
    renderCompact();
    expect(current().textContent).toContain("Fable 5.2");
    expect(document.activeElement).toBe(current());
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.getByRole("slider", { name: "Reasoning" })).toBeTruthy();
    // No panel head: the popover closes on Escape or an outside press.
    expect(screen.queryByRole("button", { name: /^Close/ })).toBeNull();
  });

  it("unfolds to the tabs, search and list when the model is clicked", () => {
    renderCompact();
    fireEvent.click(current());
    expect(screen.getByRole("listbox")).toBeTruthy();
    expect(screen.getByRole("tablist", { name: "Providers" })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("combobox"));
  });

  it("keeps the check on the applied model as the keyboard highlight moves", () => {
    renderCompact();
    fireEvent.click(current());
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "ArrowDown" });
    const applied = option(/^Claude Fable 5\.2(?! Fast)/);
    expect(applied.getAttribute("aria-current")).toBe("true");
    expect(applied.querySelector('[data-icon="check"]')).toBeTruthy();
    expect(option(/Fast/).getAttribute("aria-selected")).toBe("true");
    expect(option(/Fast/).querySelector('[data-icon="check"]')).toBeNull();
  });

  it("unfolds on an arrow key, and typing seeds the search", () => {
    renderCompact();
    fireEvent.keyDown(current(), { key: "ArrowDown" });
    expect(screen.getByRole("listbox")).toBeTruthy();
    cleanup();
    renderCompact();
    fireEvent.keyDown(current(), { key: "f" });
    expect((screen.getByRole("combobox") as HTMLInputElement).value).toBe("f");
  });

  it("folds back on Escape before it closes", () => {
    const { onClose } = renderCompact();
    fireEvent.click(current());
    const search = screen.getByRole("combobox");
    fireEvent.change(search, { target: { value: "fast" } });
    fireEvent.keyDown(search, { key: "Escape" });
    expect((search as HTMLInputElement).value).toBe("");
    fireEvent.keyDown(search, { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(document.activeElement).toBe(current());
    expect(onClose).not.toHaveBeenCalled();
  });

  it("keeps the slider's arrow keys for the slider", async () => {
    const { setThinkingLevel } = await import("./agent");
    renderCompact();
    fireEvent.keyDown(screen.getByRole("slider", { name: "Reasoning" }), { key: "ArrowRight" });
    expect(setThinkingLevel).toHaveBeenCalledWith("high");
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("still asks before a paid model", () => {
    const { onSelectModel } = renderCompact();
    fireEvent.click(current());
    fireEvent.click(option(/Claude Fable 5\.2 Fast/));
    expect(onSelectModel).not.toHaveBeenCalled();
    expect(screen.getByText("Claude Fable 5.2 Fast spends real money.")).toBeTruthy();
  });
});

it("requires fresh consent even for the currently active paid model on Send next", () => {
  const onSelectModel = vi.fn();
  render(
    <ModelPanel
      state={{ ...STATE, model: MODELS[1].id }}
      models={MODELS}
      modelsFailed={false}
      running
      sendNext={{}}
      onSelectModel={onSelectModel}
      second={null}
      onClose={vi.fn()}
    />,
  );
  fireEvent.click(option(/Claude Fable 5\.2 Fast/));
  expect(onSelectModel).not.toHaveBeenCalled();
  expect(screen.getByText(/Only this queued turn/)).toBeTruthy();
  fireEvent.click(screen.getByText("Use it and pay"));
  expect(onSelectModel).toHaveBeenCalledWith(MODELS[1].id, { confirmPaid: true });
});

it("hides providers from tabs, stars and search, restoring stars when shown", () => {
  const { onSelectModel } = renderPanel();
  fireEvent.keyDown(screen.getByRole("combobox"), { key: "d", ctrlKey: true });
  expect(screen.getByRole("tab", { name: "Favourites" })).toBeTruthy();
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "fable" } });
  act(() => setProviderVisible("anthropic", false));
  expect(screen.queryByRole("option")).toBeNull();
  expect(screen.queryByRole("tab")).toBeNull();
  expect(screen.getByText(/Settings → AI Providers/)).toBeTruthy();
  expect(onSelectModel).not.toHaveBeenCalled();
  act(() => setProviderVisible("anthropic", true));
  expect(option(/Claude Fable 5.2 Fast/)).toBeTruthy();
  fireEvent.click(screen.getByRole("tab", { name: "Favourites" }));
  expect(screen.getAllByRole("option")).toHaveLength(1);
  expect(option(/starred/)).toBeTruthy();
  fireEvent.keyDown(screen.getByRole("combobox"), { key: "d", ctrlKey: true });
});

it("cancels a pending paid choice if the provider is hidden in another window", () => {
  const { onSelectModel } = renderPanel();
  fireEvent.click(option(/Claude Fable 5\.2 Fast/));
  expect(screen.getByText("Use it and pay")).toBeTruthy();
  act(() => {
    localStorage.setItem("gg.hidden-providers", '["anthropic"]');
    window.dispatchEvent(new StorageEvent("storage", { key: "gg.hidden-providers" }));
  });
  expect(screen.queryByText("Use it and pay")).toBeNull();
  expect(onSelectModel).not.toHaveBeenCalled();
  act(() => setProviderVisible("anthropic", true));
});
