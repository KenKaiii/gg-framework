// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

// Each page is exercised by its own tests; here they are stand-ins, so this
// file covers only the screen: the header, the tabs, and Back.
vi.mock("./GeneralPage", () => ({ GeneralPage: () => <p>general page</p> }));
vi.mock("./McpPage", () => ({ McpPage: () => <p>mcp page</p> }));
vi.mock("./AboutPage", () => ({ AboutPage: () => <p>about page</p> }));

vi.mock("./LoginScreen", () => ({ LoginScreen: () => <p>providers page</p> }));
vi.mock("./agent", () => ({
  waitForReady: () => Promise.resolve(),
  hasModelSource: () => Promise.resolve(false),
  getPhoneStatus: vi.fn(() =>
    Promise.resolve({ relay: null, online: false, phones: [], pairing: null }),
  ),
  setPhoneRelay: vi.fn(),
  startPhonePairing: vi.fn(),
  cancelPhonePairing: vi.fn(),
  unpairPhone: vi.fn(),
  openUrl: vi.fn(),
}));

import type { PhoneStatus } from "@kenkaiiii/gg-protocol";
import { getPhoneStatus } from "./agent";
import { SETTINGS_PAGE_WAIT_MS } from "./settings-ready";
import { SettingsScreen } from "./SettingsScreen";
// Loaded up front so its lazy chunk resolves at once, as it does in the app.
import "./RemotePage";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function waiting(): boolean {
  return document.querySelector(".settings-screen")?.classList.contains("is-waiting") ?? false;
}

async function renderScreen(props: Partial<Parameters<typeof SettingsScreen>[0]> = {}) {
  const onClose = vi.fn();
  render(<SettingsScreen onClose={onClose} {...props} />);
  // Let the status loads settle.
  await act(async () => {
    await Promise.resolve();
  });
  return { onClose };
}

function heading(): string | null {
  return screen.getByRole("heading", { level: 1 }).textContent;
}

describe("SettingsScreen", () => {
  it("titles the header after the open tab and follows the tab bar", async () => {
    await renderScreen();

    expect(heading()).toBe("General");
    expect(screen.getByText("general page")).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: "MCP" }));

    expect(heading()).toBe("MCP");
    expect(screen.getByText("mcp page")).toBeTruthy();
    expect(screen.queryByText("general page")).toBeNull();
  });

  it.each([
    ["horizontal", "ArrowRight", "ArrowLeft"],
    ["vertical", "ArrowDown", "ArrowUp"],
  ] as const)(
    "uses the %s tab list's arrow keys and moves focus",
    async (orientation, next, back) => {
      const navSlot =
        orientation === "vertical" ? render(<aside />).getByRole("complementary") : null;
      await renderScreen({ navSlot });
      expect(screen.getByRole("tablist").getAttribute("aria-orientation")).toBe(orientation);
      const general = screen.getByRole("tab", { name: "General" });
      general.focus();
      fireEvent.keyDown(general, { key: orientation === "vertical" ? "ArrowRight" : "ArrowDown" });
      expect(heading()).toBe("General");
      fireEvent.keyDown(general, { key: next });
      expect(heading()).toBe("Phone");
      const phone = screen.getByRole("tab", { name: "Phone", selected: true });
      expect(document.activeElement).toBe(phone);
      await screen.findByRole("button", { name: "Show code" });
      fireEvent.keyDown(phone, { key: back });
      expect(heading()).toBe("General");
      expect(document.activeElement).toBe(general);
    },
  );

  it("opens on the requested tab", async () => {
    await renderScreen({ initialTab: "providers" });

    expect(heading()).toBe("AI Providers");
    expect(await screen.findByText("providers page")).toBeTruthy();
    expect(waiting()).toBe(false);
    expect(screen.getByRole("tab", { name: "AI Providers" }).getAttribute("aria-selected")).toBe(
      "true",
    );
  });

  it("holds a page back until its first load lands, so it never paints half-loaded", async () => {
    let land: (status: PhoneStatus) => void = () => {};
    vi.mocked(getPhoneStatus).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          land = resolve;
        }),
    );
    await renderScreen({ initialTab: "remote" });
    // The page is a lazy chunk: wait until it has asked for its status.
    await waitFor(() => expect(getPhoneStatus).toHaveBeenCalled());
    // Still loading: the page (and the Off it would flip from) stays hidden.
    expect(waiting()).toBe(true);

    await act(async () => {
      land({ relay: "wss://relay.example.com", online: true, phones: [], pairing: null });
      await Promise.resolve();
    });

    expect(waiting()).toBe(false);
    expect(screen.getByText("Online")).toBeTruthy();
  });

  it("stops waiting on a slow page and lets its own loading state show", async () => {
    vi.useFakeTimers();
    vi.mocked(getPhoneStatus).mockImplementationOnce(() => new Promise(() => {}));
    await renderScreen({ initialTab: "remote" });
    expect(waiting()).toBe(true);

    act(() => {
      vi.advanceTimersByTime(SETTINGS_PAGE_WAIT_MS);
    });

    expect(waiting()).toBe(false);
  });

  it("waits on return even after visiting a tab with no holds", async () => {
    await renderScreen({ initialTab: "remote" });
    await screen.findByRole("button", { name: "Show code" });
    const panel = screen.getByRole("tabpanel");
    fireEvent.click(screen.getByRole("tab", { name: "Phone" }));
    expect(screen.getByRole("tabpanel")).toBe(panel);
    fireEvent.click(screen.getByRole("tab", { name: "MCP" }));
    vi.mocked(getPhoneStatus).mockImplementationOnce(() => new Promise(() => {}));
    fireEvent.click(screen.getByRole("tab", { name: "Phone" }));
    expect(waiting()).toBe(true);
    expect(screen.getByRole("tabpanel").getAttribute("aria-busy")).toBe("true");
  });

  it("never holds a page that has nothing to load", async () => {
    await renderScreen({ initialTab: "remote" });
    fireEvent.click(screen.getByRole("tab", { name: "MCP" }));
    expect(waiting()).toBe(false);
  });

  it("lays Phone out as rows: just pairing, with no Telegram bot", async () => {
    await renderScreen({ initialTab: "remote" });

    expect(heading()).toBe("Phone");
    expect(document.querySelector(".cs-head button")).toBeNull();
    expect(screen.queryByRole("textbox", { name: "Relay address" })).toBeNull();
    expect(screen.getByRole("button", { name: "Show code" })).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "Bot token" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Start serving" })).toBeNull();
  });

  it("lists the Settings pages in order and opens About", async () => {
    await renderScreen();
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      "General",
      "Phone",
      "AI Providers",
      "MCP",
      "About",
    ]);

    fireEvent.click(screen.getByRole("tab", { name: "About" }));

    expect(heading()).toBe("About");
    // About's page loads on demand; that first open has its own test file.
    expect(await screen.findByText("about page")).not.toBeNull();
  });

  it("goes back with the Back button", async () => {
    const { onClose } = await renderScreen();

    fireEvent.click(screen.getByRole("button", { name: "Back" }));

    expect(onClose).toHaveBeenCalledOnce();
  });
});

it("keeps desktop Back visible and filtered tabs reachable by keyboard", async () => {
  const navSlot = render(<aside />).getByRole("complementary");
  const { onClose } = await renderScreen({ navSlot });
  expect(navSlot.querySelector(".side-foot")).toBeNull();
  const input = screen.getByRole("searchbox");
  fireEvent.change(input, { target: { value: "ollama" } });
  expect(screen.getByRole("tab", { name: "AI Providers" }).tabIndex).toBe(0);
  fireEvent.keyDown(input, { key: "Enter" });
  expect(heading()).toBe("AI Providers");
  fireEvent.keyDown(input, { key: "Escape" });
  expect(screen.getAllByRole("tab")).toHaveLength(5);
  fireEvent.click(screen.getByText("Back"));
  expect(onClose).toHaveBeenCalledOnce();
});
