// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { getKeepAwake, getSettings, saveSettings, setKeepAwake } from "./agent";
import { GeneralPage } from "./GeneralPage";

vi.mock("./agent", () => ({
  getSettings: vi.fn(),
  saveSettings: vi.fn(),
  getPermissionsStatus: vi.fn(() => Promise.resolve({ applicable: true, granted: false })),
  openPermissionsSettings: vi.fn(),
  getKeepAwake: vi.fn(() => Promise.resolve(true)),
  setKeepAwake: vi.fn((on: boolean) => Promise.resolve(on)),
}));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  localStorage.clear();
});

async function renderPage(configured = true): Promise<HTMLInputElement> {
  vi.mocked(getSettings).mockResolvedValue({ projectsRoot: "/Users/me/gg-projects", configured });
  render(<GeneralPage />);
  return (await screen.findByDisplayValue("/Users/me/gg-projects")) as HTMLInputElement;
}

describe("GeneralPage", () => {
  it("saves the shown default folder when it was never saved (issue #125)", async () => {
    vi.mocked(saveSettings).mockResolvedValue();
    const field = await renderPage(false);
    expect(screen.getByText(/Not saved yet/)).toBeDefined();
    fireEvent.blur(field);
    await waitFor(() => expect(saveSettings).toHaveBeenCalledWith("/Users/me/gg-projects"));
    await waitFor(() => expect(screen.getByText("Where new projects are created")).toBeDefined());
  });

  it("doesn't re-save an unchanged folder that is already saved", async () => {
    const field = await renderPage();
    fireEvent.blur(field);
    expect(saveSettings).not.toHaveBeenCalled();
  });

  it("uses switches for on and off, with no status badges or dots", async () => {
    await renderPage();
    const awake = await screen.findByRole("switch", { name: "Keep awake" });
    await waitFor(() => expect(awake.hasAttribute("disabled")).toBe(false));
    expect(getKeepAwake).toHaveBeenCalled();
    fireEvent.click(awake);
    await waitFor(() => expect(setKeepAwake).toHaveBeenCalledWith(false));
    expect(screen.getByRole("switch", { name: "Sound" })).toBeTruthy();
    expect(screen.getByRole("switch", { name: "Home animation" })).toBeTruthy();
    expect(document.querySelector(".badge")).toBeNull();
  });

  it("asks for Full Disk Access with a button while it isn't granted", async () => {
    await renderPage();
    expect(await screen.findByRole("button", { name: /Grant access/ })).toBeTruthy();
  });
});

describe("Notifications switch", () => {
  it("is on by default and saves its state on this computer", async () => {
    await renderPage();
    const sw = screen.getByRole("switch", { name: "Notifications" });
    expect(sw.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(sw);
    expect(localStorage.getItem("gg-notifications-enabled")).toBe("0");
    expect(sw.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(sw);
  });
});
