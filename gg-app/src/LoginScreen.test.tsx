// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { AuthProvider, SidecarEvent } from "./agent";
import { authLogout, authStatus, openUrl, providerTools, type ProviderToolsStatus } from "./agent";
import { LoginScreen } from "./LoginScreen";

const listeners = vi.hoisted(() => new Set<(e: SidecarEvent) => void>());

vi.mock("./agent", () => ({
  authStatus: vi.fn(),
  authLogout: vi.fn(),
  openUrl: vi.fn(),
  providerTools: vi.fn(),
  subscribe: (fn: (e: SidecarEvent) => void) => {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
}));

function providers(connected: string[]): AuthProvider[] {
  return [
    { value: "anthropic", label: "Anthropic", description: "", methods: ["oauth"] },
    { value: "xai", label: "xAI (Grok)", description: "", methods: ["apikey"] },
  ].map((p) => ({ ...p, connected: connected.includes(p.value) })) as AuthProvider[];
}

/** Deliver one frame the way the sidecar/Rust fan-out would. */
async function emit(type: string, data: Record<string, unknown> = {}): Promise<void> {
  await act(async () => {
    for (const fn of listeners) fn({ type, data } as SidecarEvent);
    await Promise.resolve();
  });
}

const ready: ProviderToolsStatus = {
  claude: { supported: true, installed: "2.1.9", target: "2.1.10", phase: "idle", percent: null },
  ollama: { installed: "0.9.0", update: null, probeFailed: false, checkFailed: false },
};
beforeEach(() => {
  vi.mocked(providerTools).mockReset().mockResolvedValue(ready);
  listeners.clear();
  vi.mocked(authStatus).mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("LoginScreen read failure", () => {
  it("says the providers couldn't be read and retries, instead of an empty grid", async () => {
    // authStatus reports a failed read as [] (the real list is never empty).
    vi.mocked(authStatus).mockResolvedValueOnce([]).mockResolvedValue(providers([]));
    await act(async () => {
      render(<LoginScreen onClose={vi.fn()} />);
    });
    expect(screen.getByText("Couldn't read your AI providers.")).toBeTruthy();
    expect(screen.queryByText("0 connected")).toBeNull();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    });

    expect(authStatus).toHaveBeenCalledTimes(2);
    expect(screen.queryByText("Couldn't read your AI providers.")).toBeNull();
    expect(screen.getByText("0 connected")).toBeTruthy();
  });
});

describe("LoginScreen cross-window auth", () => {
  it("refreshes connection state when another window connects a provider", async () => {
    vi.mocked(authStatus).mockResolvedValue(providers([]));
    await act(async () => {
      render(<LoginScreen onClose={vi.fn()} />);
    });
    expect(screen.getByText("0 connected")).toBeTruthy();

    // Another window completed a login; auth.json is shared, so this screen is
    // now stale. Without the auth_change subscription it stayed at "0 connected"
    // until the screen was reopened.
    vi.mocked(authStatus).mockResolvedValue(providers(["anthropic"]));
    await emit("auth_change", { provider: "anthropic" });

    expect(screen.getByText("1 connected")).toBeTruthy();
  });

  it("refreshes when another window disconnects a provider", async () => {
    vi.mocked(authStatus).mockResolvedValue(providers(["anthropic"]));
    await act(async () => {
      render(<LoginScreen onClose={vi.fn()} />);
    });
    expect(screen.getByText("1 connected")).toBeTruthy();

    // Logout is native (Rust), so the sidecar never sees it — Rust emits
    // auth_change directly. `auth_done` would be the wrong signal here: nothing
    // logged in.
    vi.mocked(authStatus).mockResolvedValue(providers([]));
    await emit("auth_change", { provider: "anthropic" });

    expect(screen.getByText("0 connected")).toBeTruthy();
  });

  it("ignores unrelated agent events", async () => {
    vi.mocked(authStatus).mockResolvedValue(providers([]));
    await act(async () => {
      render(<LoginScreen onClose={vi.fn()} />);
    });
    expect(authStatus).toHaveBeenCalledTimes(1);

    await emit("text_delta", { text: "hi" });
    await emit("run_end", {});

    // A re-read per streamed token would be absurd.
    expect(authStatus).toHaveBeenCalledTimes(1);
  });

  it("shows the Local models tile, naming the servers it covers, and the Hugging Face tile", async () => {
    vi.mocked(authStatus).mockResolvedValue(providers([]));
    await act(async () => {
      render(<LoginScreen onClose={vi.fn()} />);
    });
    // Not clicking them: the real modals would call agent functions this test's
    // minimal mock doesn't define. The tiles themselves are what need pinning.
    expect(screen.getByText("Local models")).toBeTruthy();
    expect(screen.getByTitle(/LM Studio.*OpenAI-compatible endpoint/)).toBeTruthy();
    expect(screen.getByText("Download models to Ollama")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Browse Hugging Face models" })).toBeTruthy();
  });
});

describe("LoginScreen providers list", () => {
  const list = (connected: string[]): AuthProvider[] =>
    [
      { value: "anthropic", label: "Anthropic", methods: ["oauth"] },
      { value: "deepseek", label: "DeepSeek", methods: ["apikey"] },
      { value: "openai", label: "OpenAI", methods: ["oauth"] },
    ].map((p) => ({
      ...p,
      description: "",
      connected: connected.includes(p.value),
      connectedMethods: connected.includes(p.value) ? p.methods : [],
    })) as AuthProvider[];

  it("groups providers by country, with how many of each are connected", async () => {
    vi.mocked(authStatus).mockResolvedValue(list(["openai"]));
    await act(async () => {
      render(<LoginScreen onClose={vi.fn()} />);
    });
    const us = screen.getByRole("region", { name: "United States" });
    expect(us.textContent).toContain("1 of 2");
    expect(screen.getByRole("region", { name: "China" }).textContent).toContain("DeepSeek");
    expect(screen.getByRole("button", { name: "Manage OpenAI" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Connect Anthropic" })).toBeTruthy();
    expect(us.textContent).toContain("ChatGPT");
    expect(us.textContent).not.toContain("Connected with");
    const controls = us.querySelectorAll(".cs-ctl")[1]!;
    expect(controls.firstElementChild?.getAttribute("aria-label")).toBe("Manage OpenAI");
    expect(controls.lastElementChild?.getAttribute("role")).toBe("switch");
  });

  it("updates when another window connects one", async () => {
    vi.mocked(authStatus).mockResolvedValue(list(["openai"]));
    await act(async () => {
      render(<LoginScreen onClose={vi.fn()} />);
    });
    expect(screen.getByRole("button", { name: "Connect DeepSeek" })).toBeTruthy();

    vi.mocked(authStatus).mockResolvedValue(list(["openai", "deepseek"]));
    await emit("auth_change", { provider: "deepseek" });

    expect(screen.getByRole("button", { name: "Manage DeepSeek" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "China" }).textContent).toContain("1 of 1");
  });
});

describe("LoginScreen retired sign-ins", () => {
  const RETIRED_MESSAGE =
    "Grok sign-in was removed: xAI offers SuperGrok and X Premium usage only in apps it partners with. Add an xAI API key instead.";
  function withRetiredSignIn(): AuthProvider[] {
    return providers([]).map((p) =>
      p.value === "xai" ? { ...p, reauthRequired: true, reauthMessage: RETIRED_MESSAGE } : p,
    );
  }

  it("shows the provider's own reconnect message and opens its login", async () => {
    vi.mocked(authStatus).mockResolvedValue(withRetiredSignIn());
    await act(async () => {
      render(<LoginScreen onClose={vi.fn()} />);
    });
    expect(screen.getByText(RETIRED_MESSAGE)).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Reconnect" }));
    });
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("removes only the retired sign-in on dismiss and hides the notice", async () => {
    vi.mocked(authStatus)
      .mockResolvedValueOnce(withRetiredSignIn())
      .mockResolvedValue(providers([]));
    vi.mocked(authLogout).mockResolvedValue(undefined);
    await act(async () => {
      render(<LoginScreen onClose={vi.fn()} />);
    });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    });
    expect(authLogout).toHaveBeenCalledWith("xai", "legacy");
    expect(screen.queryByText(RETIRED_MESSAGE)).toBeNull();
  });
});

it("keeps native login live during a late tool read and ignores its stale result", async () => {
  vi.mocked(authStatus).mockResolvedValue(providers([]));
  let resolve!: (value: ProviderToolsStatus) => void;
  vi.mocked(providerTools).mockReturnValueOnce(
    new Promise((r) => {
      resolve = r;
    }),
  );
  const slot = render(<header />).getByRole("banner");
  await act(async () => {
    render(<LoginScreen headerSlot={slot} />);
  });
  expect(screen.getByRole("button", { name: "Connect Anthropic" })).toBeTruthy();
  const tool = screen.getByText("Anthropic").parentElement;
  const ollama = screen.getByText("Ollama");
  const refresh = screen.getByRole("button", { name: /Refresh providers/ });
  expect(slot.contains(refresh)).toBe(true);
  await act(async () => {
    fireEvent.click(refresh);
  });
  expect(providerTools).toHaveBeenLastCalledWith("check");
  expect(authStatus).toHaveBeenCalledTimes(2);
  await act(async () => {
    resolve({ ...ready, claude: { ...ready.claude, installed: null } });
  });
  expect(tool?.contains(screen.getByText("v2.1.9 → v2.1.10"))).toBe(true);
  expect(screen.getByText("Ollama")).toBe(ollama);
  expect(screen.getByRole("button", { name: /Update Claude Code/ })).toBeTruthy();
});

it("reattaches to an install, polls only while running and retries a safe failure", async () => {
  vi.useFakeTimers();
  vi.mocked(authStatus).mockResolvedValue(providers(["anthropic"]));
  vi.mocked(providerTools)
    .mockResolvedValueOnce({
      ...ready,
      claude: { ...ready.claude, phase: "download", percent: 15 },
    })
    .mockResolvedValueOnce({ ...ready, claude: { ...ready.claude, phase: "failed" } });
  await act(async () => {
    render(<LoginScreen />);
  });
  expect(screen.getByText("Downloading 15%")).toBeTruthy();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(700);
  });
  expect(screen.getByText("Install failed")).toBeTruthy();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2000);
  });
  expect(providerTools).toHaveBeenCalledTimes(2);
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: /Retry installing/ }));
  });
  expect(providerTools).toHaveBeenLastCalledWith("install");
  expect(screen.getByRole("button", { name: "Manage Anthropic" })).toBeTruthy();
});

it("opens only the official Ollama download and rechecks on return", async () => {
  vi.mocked(authStatus).mockResolvedValue(providers([]));
  vi.mocked(providerTools).mockResolvedValueOnce({
    ...ready,
    ollama: { ...ready.ollama, update: "0.10.0" },
  });
  await act(async () => {
    render(<LoginScreen />);
  });
  expect(
    screen.getByText("Ollama").parentElement?.contains(screen.getByText("v0.9.0 → v0.10.0")),
  ).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: /Update Ollama/ }));
  expect(openUrl).toHaveBeenCalledWith("https://ollama.com/download");
  await act(async () => {
    window.dispatchEvent(new Event("focus"));
  });
  expect(providerTools).toHaveBeenLastCalledWith("check");
  expect(screen.queryByRole("button", { name: /Update Ollama/ })).toBeNull();
});

it("hides providers on this computer without signing out, and follows storage updates", async () => {
  vi.mocked(authStatus).mockImplementation(async (onLocal) => {
    onLocal?.(true);
    return providers(["anthropic"]);
  });
  vi.mocked(authLogout).mockClear();
  await act(async () => {
    render(<LoginScreen />);
  });
  const toggle = screen.getByRole("switch", { name: "Show in model picker: Anthropic" });
  expect(screen.getByRole("switch", { name: /Local models/ })).toBeTruthy();
  expect(screen.queryByRole("switch", { name: /Grok/ })).toBeNull();
  expect(toggle.getAttribute("aria-checked")).toBe("true");
  fireEvent.click(toggle);
  expect(toggle.getAttribute("aria-checked")).toBe("false");
  expect(screen.getByRole("button", { name: "Manage Anthropic" })).toBeTruthy();
  expect(authLogout).not.toHaveBeenCalled();
  expect(localStorage.getItem("gg.hidden-providers")).toBe('["anthropic"]');
  act(() => {
    localStorage.setItem("gg.hidden-providers", "[]");
    window.dispatchEvent(new StorageEvent("storage", { key: "gg.hidden-providers" }));
  });
  expect(toggle.getAttribute("aria-checked")).toBe("true");
});

it("lets accounts load and retry when tool status is unavailable", async () => {
  vi.mocked(authStatus).mockResolvedValue(providers(["anthropic"]));
  vi.mocked(providerTools).mockRejectedValueOnce(new Error("private detail"));
  await act(async () => {
    render(<LoginScreen />);
  });
  expect(screen.getByRole("button", { name: "Manage Anthropic" })).toBeTruthy();
  expect(screen.queryByText(/private detail/)).toBeNull();
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  });
  expect(providerTools).toHaveBeenLastCalledWith("check");
  expect(screen.getByText("Update check complete.")).toBeTruthy();
});

it("never waits on or starts provider tools during onboarding", async () => {
  vi.mocked(authStatus).mockResolvedValue(providers([]));
  await act(async () => {
    render(<LoginScreen setup={{ onRefresh: vi.fn(), disabled: false }} />);
  });
  expect(screen.getByRole("button", { name: "Connect" })).toBeTruthy();
  expect(providerTools).not.toHaveBeenCalled();
});
