// @vitest-environment jsdom
import { holdModalExit } from "./modal-exit.test-support";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  authApiKey,
  authOAuthStart,
  authSetBaseUrl,
  openRouterCatalog,
  subscribe,
  type AuthProvider,
  type SidecarEvent,
} from "./agent";
import { ProviderLoginModal } from "./ProviderLoginModal";

vi.mock("./agent", () => ({
  openUrl: vi.fn(),
  authApiKey: vi.fn(),
  authOAuthStart: vi.fn(),
  authOAuthCode: vi.fn(),
  authLogout: vi.fn(),
  authSetBaseUrl: vi.fn(),
  openRouterCatalog: vi.fn(),
  subscribe: vi.fn(() => () => {}),
}));

const authApiKeyMock = vi.mocked(authApiKey);
const authSetBaseUrlMock = vi.mocked(authSetBaseUrl);
const catalogMock = vi.mocked(openRouterCatalog);

const OPENROUTER: AuthProvider = {
  value: "openrouter",
  label: "OpenRouter",
  description: "multi-provider gateway",
  methods: ["apikey"],
  apiKeyLabel: "OpenRouter",
  allowCustomBaseUrl: true,
  defaultBaseUrl: "https://openrouter.ai/api/v1",
  connected: false,
  connectedMethods: [],
};

beforeEach(() => {
  catalogMock.mockResolvedValue({
    synced: false,
    count: 0,
    baseUrl: "https://openrouter.ai/api/v1",
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it("identifies an existing key as Manage and keeps replacement separate from disconnect", () => {
  render(
    <ProviderLoginModal
      provider={{
        value: "minimax",
        label: "MiniMax",
        methods: ["apikey"],
        description: "MiniMax M3",
        connected: true,
        connectedMethods: ["apikey"],
      }}
      onClose={vi.fn()}
      onChanged={vi.fn()}
    />,
  );
  const dialog = screen.getByRole("dialog", { name: /^Manage MiniMax/ });
  expect(dialog.querySelector(".modal-title .pmark")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Disconnect" })).toBeTruthy();
  const replace = screen.getByRole("button", { name: "Replace key" });
  expect(replace.hasAttribute("disabled")).toBe(true);
  fireEvent.change(screen.getByLabelText("MiniMax API key"), { target: { value: "test-value" } });
  expect(replace.hasAttribute("disabled")).toBe(false);
});

describe("ProviderLoginModal dismissal", () => {
  it.each(["Escape", "backdrop", "corner", "footer", "connect"])(
    "keeps the form until its local exit ends via %s",
    async (action) => {
      const onClose = vi.fn();
      const props = { provider: OPENROUTER, onClose, onChanged: vi.fn() };
      const { rerender } = render(<ProviderLoginModal {...props} />);
      const panel = screen.getByRole("dialog");
      const { animations, finish } = holdModalExit(panel);
      const backdrop = panel.parentElement!;
      if (action === "Escape") fireEvent.keyDown(document, { key: "Escape" });
      else if (action === "backdrop") fireEvent.mouseDown(backdrop);
      else if (action === "connect") {
        authApiKeyMock.mockResolvedValueOnce(undefined);
        fireEvent.change(screen.getByPlaceholderText("Paste your API key"), {
          target: { value: "fixture" },
        });
        await act(async () => {
          fireEvent.click(screen.getByText("Connect"));
        });
        rerender(<ProviderLoginModal {...props} provider={{ ...OPENROUTER, connected: true }} />);
        expect(panel.querySelector(".modal-title")?.textContent).toContain("Connect OpenRouter");
      } else
        fireEvent.click(
          screen.getAllByRole("button", { name: "Close" })[action === "corner" ? 0 : 1]!,
        );
      expect(panel.inert).toBe(true);
      expect(backdrop.hasAttribute("data-exiting")).toBe(true);
      fireEvent.keyDown(document, { key: "Escape" });
      expect(animations).toHaveBeenCalledOnce();
      expect(onClose).not.toHaveBeenCalled();
      await act(async () => finish());
      expect(onClose).toHaveBeenCalledOnce();
    },
  );
});

describe("ProviderLoginModal — custom base URL", () => {
  it("sends the typed base URL with a new key", async () => {
    authApiKeyMock.mockResolvedValue(undefined);
    const onClose = vi.fn();
    render(<ProviderLoginModal provider={OPENROUTER} onClose={onClose} onChanged={vi.fn()} />);

    fireEvent.change(screen.getByPlaceholderText("Paste your API key"), {
      target: { value: "sk-or-1" },
    });
    fireEvent.change(screen.getByLabelText("API base URL"), {
      target: { value: "https://gw.example.com/v1" },
    });
    fireEvent.click(screen.getByText("Connect"));

    await waitFor(() =>
      expect(authApiKeyMock).toHaveBeenCalledWith(
        "openrouter",
        "sk-or-1",
        undefined,
        "https://gw.example.com/v1",
      ),
    );
    expect(onClose).toHaveBeenCalled();
  });

  it("saves only the base URL for a connected key and drops a stale synced list", async () => {
    catalogMock.mockResolvedValueOnce({
      synced: true,
      count: 12,
      baseUrl: "https://openrouter.ai/api/v1",
    });
    catalogMock.mockResolvedValueOnce({
      synced: false,
      count: 0,
      baseUrl: "https://gw.example.com/v1",
    });
    render(
      <ProviderLoginModal
        provider={{ ...OPENROUTER, connected: true, connectedMethods: ["apikey"] }}
        onClose={vi.fn()}
        onChanged={vi.fn()}
      />,
    );
    expect(await screen.findByText(/Model list synced from the endpoint \(12\)/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText("API base URL"), {
      target: { value: "https://gw.example.com/v1" },
    });
    fireEvent.click(screen.getByText("Save base URL"));

    await waitFor(() =>
      expect(authSetBaseUrlMock).toHaveBeenCalledWith("openrouter", "https://gw.example.com/v1"),
    );
    await waitFor(() => expect(catalogMock).toHaveBeenCalledWith("reset"));
    expect(await screen.findByText(/Sync models to list what this endpoint serves/)).toBeTruthy();
  });

  it("syncs the model list and reports what was left out", async () => {
    render(
      <ProviderLoginModal
        provider={{ ...OPENROUTER, connected: true, connectedMethods: ["apikey"] }}
        onClose={vi.fn()}
        onChanged={vi.fn()}
      />,
    );
    await screen.findByText(/Using the built-in model list/);
    catalogMock.mockResolvedValueOnce({
      synced: true,
      count: 390,
      skipped: 65,
      baseUrl: "https://openrouter.ai/api/v1",
    });

    fireEvent.click(screen.getByText("Sync models"));

    expect(
      await screen.findByText(
        "Synced 390 models from openrouter.ai (65 without tool calling left out).",
      ),
    ).toBeTruthy();
    expect(catalogMock).toHaveBeenCalledWith("sync");
  });

  it("shows no base URL field for providers that don't take one", () => {
    render(
      <ProviderLoginModal
        provider={{ ...OPENROUTER, value: "deepseek", allowCustomBaseUrl: false }}
        onClose={vi.fn()}
        onChanged={vi.fn()}
      />,
    );

    expect(screen.queryByLabelText("API base URL")).toBeNull();
    expect(catalogMock).not.toHaveBeenCalled();
  });
});

describe("ProviderLoginModal — what each key bills", () => {
  const KIMI: AuthProvider = {
    value: "moonshot",
    label: "Kimi (Moonshot)",
    description: "Kimi K3",
    methods: ["apikey"],
    apiKeyLabel: "Kimi",
    apiKeyVariants: [
      {
        key: "kimi-code",
        label: "Kimi Code plan",
        kind: "plan",
        billing: "Uses your Kimi Code plan. Create the key in the Kimi Code Console.",
      },
      {
        key: "moonshot",
        label: "Moonshot API",
        kind: "payg",
        billing: "Pay-per-token from platform.moonshot.ai.",
      },
    ],
    connected: false,
    connectedMethods: [],
  };

  it("shows the chosen key type's billing and stores the key under it", async () => {
    authApiKeyMock.mockResolvedValue(undefined);
    render(<ProviderLoginModal provider={KIMI} onClose={vi.fn()} onChanged={vi.fn()} />);
    expect(screen.getByText(/Uses your Kimi Code plan/)).toBeDefined();

    fireEvent.click(screen.getByRole("radio", { name: "Moonshot API" }));
    expect(screen.getByText("Pay-per-token from platform.moonshot.ai.")).toBeDefined();
    expect(screen.queryByText(/Uses your Kimi Code plan/)).toBeNull();

    fireEvent.change(screen.getByPlaceholderText("Paste your API key"), {
      target: { value: "sk-moonshot" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Connect" }));
    await waitFor(() =>
      expect(authApiKeyMock).toHaveBeenCalledWith("moonshot", "sk-moonshot", "moonshot", undefined),
    );
  });

  it("tells a single-key provider's guidance, such as GLM's Coding Plan limit", () => {
    const glm: AuthProvider = {
      value: "glm",
      label: "Z.AI (GLM)",
      description: "GLM-5.3",
      methods: ["apikey"],
      apiKeyLabel: "Z.AI",
      methodGuidance: [
        {
          method: "apikey",
          label: "Z.AI API key",
          billing: "Pay-per-token from your Z.AI account balance.",
          when: "GLM Coding Plan quota can't be used here: Z.AI limits the plan to the tools it lists.",
        },
      ],
      connected: false,
      connectedMethods: [],
    };
    render(<ProviderLoginModal provider={glm} onClose={vi.fn()} onChanged={vi.fn()} />);
    expect(screen.getByText(/Z.AI account balance/)).toBeDefined();
    expect(screen.getByText(/Coding Plan quota can't be used here/)).toBeDefined();
  });

  it("labels the OpenAI sign-in Continue with ChatGPT", () => {
    const openai: AuthProvider = {
      value: "openai",
      label: "OpenAI",
      description: "GPT-6.2 Sol",
      methods: ["oauth", "apikey"],
      apiKeyLabel: "OpenAI",
      methodGuidance: [
        {
          method: "oauth",
          label: "Continue with ChatGPT",
          billing: "Uses your ChatGPT plan.",
          when: "",
        },
        { method: "apikey", label: "OpenAI API key", billing: "Pay-per-token.", when: "" },
      ],
      connected: false,
      connectedMethods: [],
    };
    render(<ProviderLoginModal provider={openai} onClose={vi.fn()} onChanged={vi.fn()} />);
    expect(screen.getByText("Continue with ChatGPT")).toBeDefined();
    fireEvent.click(screen.getAllByRole("button", { name: "Connect" })[0]!);
    expect(screen.getByRole("button", { name: "Continue with ChatGPT" })).toBeDefined();
  });
});

describe("ProviderLoginModal — first ChatGPT sign-in", () => {
  const OPENAI: AuthProvider = {
    value: "openai",
    label: "OpenAI",
    description: "GPT-6 Luna",
    methods: ["oauth", "apikey"],
    methodGuidance: [
      {
        method: "oauth",
        label: "Continue with ChatGPT",
        billing: "Uses your ChatGPT plan.",
        when: "",
      },
      { method: "apikey", label: "OpenAI API key", billing: "Pay-per-token.", when: "" },
    ],
    connected: false,
    connectedMethods: [],
  };

  async function signIn(onClose: () => void): Promise<void> {
    let listener: ((e: SidecarEvent) => void) | undefined;
    vi.mocked(subscribe).mockImplementation((fn) => {
      listener = fn as (e: SidecarEvent) => void;
      return () => {};
    });
    vi.mocked(authOAuthStart).mockResolvedValue(undefined);
    render(<ProviderLoginModal provider={OPENAI} onClose={onClose} onChanged={vi.fn()} />);
    fireEvent.click(screen.getAllByRole("button", { name: "Connect" })[0]!);
    fireEvent.click(screen.getByRole("button", { name: "Continue with ChatGPT" }));
    await waitFor(() => expect(authOAuthStart).toHaveBeenCalledWith("openai"));
    await act(async () => {
      listener!({ type: "auth_done", data: { provider: "openai" } } as SidecarEvent);
    });
  }

  beforeEach(() => localStorage.removeItem("gg-chatgpt-plan-welcomed"));

  // GitHub #156: a sign-in stuck on OpenAI's "only available to members of
  // its workspace" page needs a way to register another account.
  it("offers a different account or workspace, even while waiting on the browser", async () => {
    vi.mocked(subscribe).mockImplementation(() => () => {});
    vi.mocked(authOAuthStart).mockResolvedValue(undefined);
    render(<ProviderLoginModal provider={OPENAI} onClose={vi.fn()} onChanged={vi.fn()} />);
    fireEvent.click(screen.getAllByRole("button", { name: "Connect" })[0]!);
    fireEvent.click(screen.getByRole("button", { name: "Continue with ChatGPT" }));
    await waitFor(() => expect(authOAuthStart).toHaveBeenCalledWith("openai"));
    expect(screen.getByText(/only for another workspace/)).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Use a different account or workspace" }));
    await waitFor(() =>
      expect(authOAuthStart).toHaveBeenLastCalledWith("openai", { account: "new" }),
    );
  });

  it("confirms plan use once, with Manage usage and Got it", async () => {
    const onClose = vi.fn();
    await signIn(onClose);
    expect(screen.getByText("You're using your ChatGPT plan")).toBeDefined();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Got it" }));
    expect(onClose).toHaveBeenCalled();
  });

  it("closes straight away on later sign-ins", async () => {
    localStorage.setItem("gg-chatgpt-plan-welcomed", "1");
    const onClose = vi.fn();
    await signIn(onClose);
    expect(screen.queryByText("You're using your ChatGPT plan")).toBeNull();
    expect(onClose).toHaveBeenCalled();
  });
});

describe("ProviderLoginModal — choosing a method", () => {
  const ANTHROPIC: AuthProvider = {
    value: "anthropic",
    label: "Anthropic",
    description: "Claude Opus 5.5",
    methods: ["oauth", "apikey"],
    apiKeyLabel: "Anthropic",
    methodGuidance: [
      {
        method: "oauth",
        label: "Sign in with Claude",
        billing: "Your Claude Pro or Max plan.",
        when: "Downloads Claude Code once (about 140 MB).",
        requires: "A Claude Pro or Max subscription.",
      },
      {
        method: "apikey",
        label: "Anthropic API key",
        billing: "Pay per token.",
        when: "Used when you're not signed in.",
      },
    ],
    connected: true,
    connectedMethods: ["oauth"],
    activeMethod: "oauth",
  };

  it("gives each option one short line, and keeps the rest for after it's picked", () => {
    render(<ProviderLoginModal provider={ANTHROPIC} onClose={vi.fn()} onChanged={vi.fn()} />);
    expect(screen.getByText("Your Claude Pro or Max plan.")).toBeDefined();
    expect(screen.queryByText(/140 MB/)).toBeNull();
    expect(screen.queryByText(/Needs:/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Replace" }));
    expect(screen.getByText(/Downloads Claude Code once/)).toBeDefined();
  });

  it("doesn't repeat a row's Disconnect in the footer with one method connected", () => {
    render(<ProviderLoginModal provider={ANTHROPIC} onClose={vi.fn()} onChanged={vi.fn()} />);
    expect(screen.getAllByRole("button", { name: "Disconnect" })).toHaveLength(1);
  });

  it("still offers Disconnect both when both are connected", () => {
    render(
      <ProviderLoginModal
        provider={{ ...ANTHROPIC, connectedMethods: ["oauth", "apikey"] }}
        onClose={vi.fn()}
        onChanged={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: "Disconnect both" })).toBeDefined();
  });
});

describe("ProviderLoginModal model list row", () => {
  it("waits for the catalog read instead of showing the built-in list first", async () => {
    let answer: (s: { synced: boolean; count: number; baseUrl: string }) => void = () => {};
    catalogMock.mockReturnValueOnce(new Promise((r) => (answer = r)));
    render(
      <ProviderLoginModal
        provider={{ ...OPENROUTER, connected: true, connectedMethods: ["apikey"] }}
        onClose={vi.fn()}
        onChanged={vi.fn()}
      />,
    );
    expect(screen.queryByText(/Using the built-in model list/)).toBeNull();
    expect(screen.queryByText("Sync models")).toBeNull();
    await act(async () =>
      answer({ synced: true, count: 12, baseUrl: "https://openrouter.ai/api/v1" }),
    );
    expect(screen.getByText(/Model list synced from the endpoint \(12\)/)).toBeTruthy();
    expect(screen.queryByText(/Using the built-in model list/)).toBeNull();
  });
});
