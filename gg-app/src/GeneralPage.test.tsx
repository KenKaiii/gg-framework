// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { getKeepAwake, getSettings, saveSettings, setKeepAwake } from "./agent";
import { GeneralPage, type GeneralUpdates } from "./GeneralPage";

vi.mock("./agent", () => ({
  getSettings: vi.fn(),
  saveSettings: vi.fn(),
  getPermissionsStatus: vi.fn(() => Promise.resolve({ applicable: true, granted: false })),
  openPermissionsSettings: vi.fn(),
  getKeepAwake: vi.fn(() => Promise.resolve(true)),
  setKeepAwake: vi.fn((on: boolean) => Promise.resolve(on)),
}));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: vi.fn(() => Promise.resolve("1.2.3")) }));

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
  it("offers one Customize button instead of a second Appearance control", async () => {
    await renderPage();
    expect(screen.getByRole("button", { name: "Customize" })).toBeTruthy();
    expect(screen.queryByText("Appearance")).toBeNull();
    expect(screen.queryByRole("radiogroup", { name: "Appearance" })).toBeNull();
  });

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

describe("GeneralPage › Updates", () => {
  const updates = (over: Partial<GeneralUpdates> = {}): GeneralUpdates => ({
    phase: "idle",
    version: null,
    progress: null,
    error: null,
    install: vi.fn(() => Promise.resolve()),
    checkNow: vi.fn(() => Promise.resolve("latest" as const)),
    ...over,
  });

  it("checks for updates by hand and says when it's the latest", async () => {
    vi.mocked(getSettings).mockResolvedValue({ projectsRoot: "/p", configured: true });
    const u = updates();
    render(<GeneralPage updates={u} />);
    fireEvent.click(screen.getByRole("button", { name: "Check for updates" }));
    await waitFor(() => expect(u.checkNow).toHaveBeenCalled());
    expect(await screen.findByText("You're on v1.2.3, the latest version")).toBeDefined();
  });

  it("offers the install once one is found, then shows the dots while it downloads", () => {
    vi.mocked(getSettings).mockResolvedValue({ projectsRoot: "/p", configured: true });
    const u = updates({ phase: "available", version: "2.0.0" });
    const { rerender } = render(<GeneralPage updates={u} />);
    fireEvent.click(screen.getByRole("button", { name: "Update and restart" }));
    expect(u.install).toHaveBeenCalled();
    rerender(<GeneralPage updates={{ ...u, phase: "installing", progress: 55 }} />);
    expect(screen.getByRole("status", { name: "Updating 55%" })).toBeDefined();
    expect(document.querySelectorAll(".update-dots i[data-on]")).toHaveLength(5);
  });

  it("has no Updates section without an updater", async () => {
    await renderPage();
    expect(screen.queryByRole("button", { name: "Check for updates" })).toBeNull();
  });
});

it("keeps reply text private by default and lets timing and sounds change independently", async () => {
  await renderPage();
  const preview = screen.getByRole("switch", { name: "Reply previews" });
  expect(preview.getAttribute("aria-checked")).toBe("false");
  expect(screen.getByRole("radio", { name: "Away" }).getAttribute("aria-checked")).toBe("true");
  fireEvent.click(screen.getByRole("radio", { name: "Other sessions" }));
  expect(localStorage.getItem("gg.notifications.timing")).toBe("other");
  fireEvent.click(screen.getByRole("switch", { name: "Questions and plans" }));
  expect(
    screen.getByRole("button", { name: "Preview questions and plans" }).hasAttribute("disabled"),
  ).toBe(true);
  expect(
    screen.getByRole("switch", { name: "Session finished" }).getAttribute("aria-checked"),
  ).toBe("true");
  fireEvent.click(preview);
  expect(localStorage.getItem("gg.notifications.previews")).toBe("1");
});
