// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { getPermissionsStatus, getSettings, saveSettings } from "./agent";
import { EmbeddedModal } from "./modal-embed";
import { SettingsModal } from "./SettingsModal";

vi.mock("./agent", () => ({
  getSettings: vi.fn(),
  saveSettings: vi.fn(),
  getPermissionsStatus: vi.fn(() => Promise.resolve({ applicable: false, granted: false })),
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

async function renderPage(): Promise<HTMLInputElement> {
  render(
    <EmbeddedModal>
      <SettingsModal onClose={vi.fn()} />
    </EmbeddedModal>,
  );
  const field = (await screen.findByDisplayValue("/Users/me/gg-projects")) as HTMLInputElement;
  return field;
}

async function renderDialog(): Promise<{ field: HTMLInputElement; onClose: () => void }> {
  vi.mocked(getSettings).mockResolvedValue({
    projectsRoot: "/Users/me/gg-projects",
    configured: true,
  });
  const onClose = vi.fn();
  render(<SettingsModal onClose={onClose} />);
  const field = (await screen.findByDisplayValue("/Users/me/gg-projects")) as HTMLInputElement;
  return { field, onClose };
}

describe("SettingsModal project folder", () => {
  it("saves the shown default folder when it was never saved (issue #125)", async () => {
    vi.mocked(getSettings).mockResolvedValue({
      projectsRoot: "/Users/me/gg-projects",
      configured: false,
    });
    vi.mocked(saveSettings).mockResolvedValue();
    const field = await renderPage();
    expect(screen.getByText(/Not saved yet/)).toBeDefined();
    fireEvent.blur(field);
    await waitFor(() => expect(saveSettings).toHaveBeenCalledWith("/Users/me/gg-projects"));
    await waitFor(() => expect(screen.getByText("Where new projects are created")).toBeDefined());
  });

  it("doesn't re-save an unchanged folder that is already saved", async () => {
    vi.mocked(getSettings).mockResolvedValue({
      projectsRoot: "/Users/me/gg-projects",
      configured: true,
    });
    const field = await renderPage();
    fireEvent.blur(field);
    expect(saveSettings).not.toHaveBeenCalled();
  });
});

describe("SettingsModal tray dialog", () => {
  it("saves the folder only on Save, then closes", async () => {
    vi.mocked(saveSettings).mockResolvedValue();
    const { field, onClose } = await renderDialog();
    expect(screen.getByText("New projects are created inside this folder")).toBeDefined();
    fireEvent.change(field, { target: { value: "  /Users/me/elsewhere  " } });
    fireEvent.blur(field);
    expect(saveSettings).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(saveSettings).toHaveBeenCalledWith("/Users/me/elsewhere"));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("closes on Cancel without saving", async () => {
    const { onClose } = await renderDialog();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(saveSettings).not.toHaveBeenCalled();
  });

  it("uses switches for on and off, with no status badges", async () => {
    await renderDialog();
    const awake = await screen.findByRole("switch", { name: "Keep awake" });
    await waitFor(() => expect(awake.hasAttribute("disabled")).toBe(false));
    expect(screen.getByRole("switch", { name: "Sound" })).toBeTruthy();
    expect(screen.getByRole("switch", { name: "Home animation" })).toBeTruthy();
    expect(screen.getByRole("radiogroup", { name: "Appearance" })).toBeTruthy();
    expect(document.querySelector(".badge")).toBeNull();
  });

  it("asks for Full Disk Access with a button until it's granted", async () => {
    vi.mocked(getPermissionsStatus).mockResolvedValueOnce({ applicable: true, granted: false });
    await renderDialog();
    expect(await screen.findByRole("button", { name: /Grant access/ })).toBeTruthy();
  });
});
