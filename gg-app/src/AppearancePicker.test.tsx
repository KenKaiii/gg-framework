// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { AppearanceButton } from "./AppearanceButton";
import { AppearanceProvider } from "./AppearancePicker";
import credits from "../public/backgrounds/credits.txt?raw";
import { BACKGROUNDS, DEFAULT_LOOK, installAppearance, readAppearance } from "./appearance";

vi.mock("./agent", () => ({ openUrl: vi.fn() }));

const root = document.documentElement;
let stop: () => void;

beforeEach(() => {
  stop = installAppearance();
});
afterEach(() => {
  cleanup();
  stop();
  localStorage.clear();
});

function click(name: string): void {
  fireEvent.click(screen.getByRole("button", { name }));
}

async function openPicker(rail = true): Promise<void> {
  render(
    <AppearanceProvider onOpen={vi.fn()}>
      <AppearanceButton rail={rail} />
    </AppearanceProvider>,
  );
  click(rail ? "Backgrounds and themes" : "Customize");
  expect(screen.getByRole("dialog", { name: "Backgrounds and themes" })).toBeTruthy();
}

describe("backgrounds and themes", () => {
  it("starts with Onyx selected instead of offering a blank wallpaper", async () => {
    await openPicker();
    expect(screen.queryByRole("button", { name: "None" })).toBeNull();
    expect(screen.getByRole("button", { name: "Onyx", pressed: true })).toBeTruthy();
    expect(root.style.getPropertyValue("--wallpaper")).toBe("var(--onyx)");
    expect(root.hasAttribute("data-drift")).toBe(true);
  });

  it("matches each artwork to a credited display name and the original thumbnail ID", async () => {
    await openPicker();
    const labels: string[] = [];
    for (const [category, ids] of Object.entries(BACKGROUNDS)) {
      click(category);
      const group = screen.getByRole("group", { name: category });
      for (const id of ids) {
        if (id === "onyx" || id === "waves") continue;
        const preview = group.querySelector<HTMLElement>(`[data-preview="${id}"]`);
        expect(preview?.style.backgroundImage).toContain(`/backgrounds/thumbs/${id}.webp`);
        labels.push(preview!.closest("button")!.textContent!);
      }
    }
    const credited = [...credits.matchAll(/^([^:\n]+): .+ — .+$/gm)].flatMap(([, names]) =>
      names.split(", "),
    );
    expect(labels.sort()).toEqual(credited.sort());
  });

  it("shuffles only the open collection without repeating or committing the current choice", async () => {
    await openPicker();
    click("Live");
    click("Koi Pond");
    expect(root.dataset.live).toBe("koi-pond");
    expect(root.hasAttribute("data-drift")).toBe(false);
    click("Shuffle backgrounds");
    expect(BACKGROUNDS.Live).toContain(root.dataset.wallpaper);
    expect(root.dataset.wallpaper).not.toBe("koi-pond");
    click("Animate background");
    expect(root.dataset.live).toBeUndefined();
    expect(root.hasAttribute("data-drift")).toBe(false);
    click("Cancel");
    expect(readAppearance()).toEqual(DEFAULT_LOOK);
    expect(root.dataset.wallpaper).toBe("onyx");
  });

  it("keeps the new stills with Onyx and Waves and reopens the applied live choice", async () => {
    await openPicker();
    for (const label of ["Sunbreak", "Lotus Rain"]) {
      click(label);
      expect(root.dataset.live).toBeUndefined();
      expect(root.hasAttribute("data-drift")).toBe(true);
    }
    click("Live");
    click("Paper Boats");
    click("Apply");
    expect(readAppearance().wallpaper).toBe("paper-boats");
    click("Backgrounds and themes");
    expect(screen.getByRole("button", { name: "Paper Boats", pressed: true })).toBeTruthy();
  });

  it("uses the same layered Waves preview in Scenes and Themes", async () => {
    await openPicker();
    for (const tab of ["Backgrounds", "Themes"]) {
      click(tab);
      const button = screen.getByRole("button", { name: "Waves" });
      const preview = button.querySelector<HTMLElement>('[data-preview="waves"]');
      expect(preview?.style.backgroundImage).toBe("var(--waves)");
      fireEvent.click(button);
      expect(root.dataset.wallpaper).toBe("waves");
      expect(root.style.getPropertyValue("--wallpaper")).toBe("var(--waves)");
    }
    click("Cancel");
    expect(root.dataset.wallpaper).toBe("onyx");
  });

  it("holds the previous scene while decoding and ignores stale choices, including after Cancel", async () => {
    const decodes: (() => void)[] = [];
    vi.stubGlobal(
      "Image",
      class {
        src = "";
        decode() {
          return new Promise<void>((resolve) => decodes.push(resolve));
        }
      },
    );
    try {
      await openPicker();
      click("Fields");
      click("Meadow");
      expect(root.dataset.wallpaper).toBe("onyx");
      decodes[1]!();
      await Promise.resolve();
      expect(root.dataset.wallpaper).toBe("meadow");
      decodes[0]!();
      await Promise.resolve();
      expect(root.dataset.wallpaper).toBe("meadow");
      click("Fields");
      click("Cancel");
      decodes[2]!();
      await Promise.resolve();
      expect(root.dataset.wallpaper).toBe("onyx");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("drops pending wallpaper fades when switching between dark and light", async () => {
    await openPicker();
    click("Themes");
    const { container } = render(
      <div className="app">
        <div className="scene-out" />
        <div className="scene-out" />
      </div>,
    );
    click("Rosewood");
    expect(container.querySelectorAll(".scene-out")).toHaveLength(2);
    click("Light");
    expect(root.dataset.theme).toBe("light");
    expect(container.querySelector(".scene-out")).toBeNull();
  });

  it("previews only in this window, then restores the prior look on Escape", async () => {
    await openPicker();
    click("Pixel");
    click("Skyline");
    expect(root.style.getPropertyValue("--wallpaper")).toContain("/backgrounds/skyline.webp");
    expect(root.hasAttribute("data-drift")).toBe(true);
    click("Themes");
    click("Light");
    click("Glacier Mist");
    expect(root.dataset.theme).toBe("light");
    expect(root.dataset.palette).toBe("Nord");
    expect(localStorage.length).toBe(0);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(root.dataset.wallpaper).toBe("onyx");
    expect(root.dataset.theme).toBe("dark");
    expect(root.style.getPropertyValue("--look-base-dark")).toBe("");
  });

  it("keeps both choices across reopen, can pause motion and only resets on Apply", async () => {
    await openPicker(false);
    click("Worlds");
    click("Moonrise");
    click("Animate background");
    click("Themes");
    click("Amber Arc");
    click("Light");
    click("Apply");
    expect(readAppearance()).toEqual({ palette: "Ayu", wallpaper: "moonrise", motion: false });
    expect(localStorage.getItem("gg-color-scheme")).toBe("light");
    expect(root.hasAttribute("data-drift")).toBe(false);
    click("Customize");
    expect(screen.getByRole("button", { name: "Moonrise", pressed: true })).toBeTruthy();
    click("Restore defaults");
    expect(root.dataset.wallpaper).toBe("onyx");
    click("Cancel");
    expect(root.dataset.wallpaper).toBe("moonrise");
    click("Customize");
    click("Restore defaults");
    click("Apply");
    expect(readAppearance()).toEqual(DEFAULT_LOOK);
    expect(root.dataset.theme).toBe("dark");
    expect(root.dataset.palette).toBeUndefined();
  });

  it("saves without reopening when the picture button is clicked again", async () => {
    await openPicker();
    click("Glade");
    click("Themes");
    click("Polar Drift");
    click("Backgrounds and themes");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(readAppearance()).toMatchObject({ palette: "Nord", wallpaper: "glade" });
    click("Backgrounds and themes");
    expect(screen.getByRole("button", { name: "Glade", pressed: true })).toBeTruthy();
  });

  it("uses the same name for every preset and its selected background", async () => {
    await openPicker();
    for (const name of ["Waves", "Cabin", "Atlantis", "Glade"]) {
      click("Themes");
      click(name);
      click("Backgrounds");
      expect(screen.getByRole("button", { name, pressed: true })).toBeTruthy();
    }
  });

  it("previews a paired preset and keeps the wallpaper when changing the palette", async () => {
    await openPicker();
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
    click("Themes");
    click("Cabin");
    expect(root.dataset).toMatchObject({ palette: "Rosé Pine", wallpaper: "cabin" });
    expect(screen.getByRole("button", { name: "Rosewood", pressed: true })).toBeTruthy();
    expect(readAppearance()).toEqual(DEFAULT_LOOK);
    click("Light");
    expect(screen.getByRole("button", { name: "Wild Blush", pressed: true })).toBeTruthy();
    click("Sea Glass");
    expect(screen.getByRole("button", { name: "Cabin", pressed: false })).toBeTruthy();
    click("Backgrounds");
    expect(screen.getByRole("button", { name: "Cabin", pressed: true })).toBeTruthy();
    click("Apply");
    expect(readAppearance()).toMatchObject({ palette: "Lagoon", wallpaper: "cabin" });
  });

  it("opens against Customize and follows it on scroll and resize", () => {
    render(
      <AppearanceProvider onOpen={vi.fn()}>
        <div className="settings-scroll">
          <AppearanceButton />
        </div>
      </AppearanceProvider>,
    );
    const button = screen.getByRole("button", { name: "Customize" });
    const rect = vi
      .spyOn(button, "getBoundingClientRect")
      .mockReturnValue(new DOMRect(550, 8, 100, 28));
    click("Customize");
    const dialog = screen.getByRole("dialog");
    expect(dialog.dataset.side).toBe("below");
    expect(dialog.style.getPropertyValue("--pop-edge")).toBe("44px");
    Object.defineProperties(dialog, { offsetWidth: { value: 372 }, offsetHeight: { value: 403 } });
    rect.mockReturnValue(new DOMRect(550, 150, 100, 28));
    fireEvent.scroll(button.parentElement!);
    expect(dialog.style.left).toBe("278px");
    expect(dialog.style.getPropertyValue("--pop-edge")).toBe("186px");
    rect.mockReturnValue(new DOMRect(550, 650, 100, 28));
    fireEvent(window, new Event("resize"));
    expect(dialog.dataset.side).toBe("above");
    expect(dialog.style.getPropertyValue("--pop-edge")).toBe(`${window.innerHeight - 650 + 8}px`);
    rect.mockReturnValue(new DOMRect(550, 300, 100, 28));
    fireEvent.animationEnd(button.parentElement!);
    expect(dialog.dataset.side).toBe("below");
    expect(dialog.style.getPropertyValue("--pop-edge")).toBe("336px");
  });

  it("offers Auto in Themes and saves it only on Apply", async () => {
    await openPicker(false);
    click("Themes");
    click("Auto");
    expect(screen.getByRole("button", { name: "Auto", pressed: true })).toBeTruthy();
    expect(localStorage.getItem("gg-color-scheme")).toBeNull();
    click("Apply");
    expect(localStorage.getItem("gg-color-scheme")).toBe("auto");
  });

  it("keeps a saved Auto scheme and recognizes a saved palette under its new name", async () => {
    localStorage.setItem("gg-color-scheme", "auto");
    localStorage.setItem("gg.appearance", JSON.stringify({ palette: "Forest" }));
    window.dispatchEvent(new StorageEvent("storage", { key: "gg.appearance" }));
    await openPicker();
    click("Themes");
    const name = root.dataset.theme === "light" ? "New Leaf" : "Pine Hollow";
    expect(screen.getByRole("button", { name, pressed: true })).toBeTruthy();
    click("Waves");
    click("Apply");
    expect(readAppearance()).toMatchObject({ palette: "Graphite", wallpaper: "waves" });
    expect(localStorage.getItem("gg-color-scheme")).toBe("auto");
  });

  it("keeps the light scheme when clicking away and lets Cancel discard the next preview", async () => {
    await openPicker();
    click("Themes");
    click("Light");
    fireEvent.click(document.body);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(localStorage.getItem("gg-color-scheme")).toBe("light");
    click("Backgrounds and themes");
    click("Fields");
    click("Cancel");
    expect(root.dataset.wallpaper).toBe("onyx");
    expect(root.dataset.theme).toBe("light");
  });

  it("keeps an applied scheme through preview cleanup when storage refuses the write", async () => {
    await openPicker();
    click("Themes");
    click("Light");
    const write = vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {
      throw new DOMException("Storage full", "QuotaExceededError");
    });
    try {
      click("Apply");
      expect(root.dataset.theme).toBe("light");
      expect(localStorage.getItem("gg-color-scheme")).toBeNull();
      click("Backgrounds and themes");
      click("Themes");
      expect(screen.getByRole("button", { name: "Light", pressed: true })).toBeTruthy();
      click("Dark");
      click("Apply");
      expect(localStorage.getItem("gg-color-scheme")).toBe("dark");
    } finally {
      write.mockRestore();
    }
  });

  it("saves just the changed wallpaper if another window changed palette and motion", async () => {
    await openPicker();
    click("Fields");
    localStorage.setItem("gg.appearance", JSON.stringify({ palette: "Forest", motion: false }));
    window.dispatchEvent(new StorageEvent("storage", { key: "gg.appearance" }));
    click("Apply");
    expect(readAppearance()).toEqual({ wallpaper: "fields", palette: "Forest", motion: false });
    expect(root.dataset.palette).toBe("Forest");
    expect(root.hasAttribute("data-drift")).toBe(false);
  });

  it("restores the newest choice from another window, even when the picker unmounts", async () => {
    await openPicker();
    click("Fields");
    localStorage.setItem("gg.appearance", JSON.stringify({ wallpaper: "wave", palette: "Forest" }));
    window.dispatchEvent(new StorageEvent("storage", { key: "gg.appearance" }));
    expect(root.dataset.wallpaper).toBe("fields");
    cleanup();
    expect(root.dataset.wallpaper).toBe("wave");
    expect(root.dataset.palette).toBe("Forest");
    expect(root.hasAttribute("data-drift")).toBe(false);
  });
});
