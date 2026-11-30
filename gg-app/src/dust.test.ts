// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dustLevel, installDust } from "./dust";

function stubReducedMotion(reduce: boolean): void {
  vi.stubGlobal("matchMedia", (media: string) => ({
    matches: reduce && media.includes("reduce"),
    media,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

let uninstall: () => void = () => {};
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  document.body.innerHTML = `<div class="studio"><button class="key" type="button">Commit</button><button class="key" type="button" aria-pressed="true">On</button><button class="key" type="button" disabled>Off</button></div>`;
});
afterEach(() => {
  uninstall();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

const keys = (): HTMLButtonElement[] => [...document.querySelectorAll<HTMLButtonElement>(".key")];

describe("dust fill", () => {
  it("starts held controls filled and leaves disabled ones alone", () => {
    stubReducedMotion(false);
    uninstall = installDust(document);
    const [plain, pressed, disabled] = keys();
    expect(dustLevel(pressed!)).toBe(1.4);
    expect(dustLevel(plain!)).toBeNull();
    expect(dustLevel(disabled!)).toBeNull();
    expect(pressed!.querySelector(":scope > canvas.dust")?.getAttribute("aria-hidden")).toBe(
      "true",
    );
  });

  it("leaves the canvas's box to CSS, so it never overhangs a fractional-width row (regression)", () => {
    stubReducedMotion(true);
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(218);
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(30);
    uninstall = installDust(document);
    const [plain] = keys();
    plain!.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
    const canvas = plain!.querySelector<HTMLCanvasElement>(":scope > canvas.dust")!;
    expect(canvas.width).toBe(218);
    expect(canvas.style.width).toBe("");
    expect(canvas.style.height).toBe("");
  });

  it("with reduced motion, fills at once on hover and empties at once on leave", () => {
    stubReducedMotion(true);
    const raf = vi.spyOn(window, "requestAnimationFrame");
    uninstall = installDust(document);
    const [plain] = keys();
    plain!.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
    expect(dustLevel(plain!)).toBe(1);
    plain!.dispatchEvent(new PointerEvent("pointerout", { bubbles: true }));
    expect(dustLevel(plain!)).toBe(0);
    expect(raf).not.toHaveBeenCalled();
  });

  it("animates the sweep when motion is allowed", () => {
    stubReducedMotion(false);
    const raf = vi.spyOn(window, "requestAnimationFrame").mockReturnValue(1);
    uninstall = installDust(document);
    const [plain] = keys();
    plain!.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
    expect(raf).toHaveBeenCalled();
    expect(dustLevel(plain!)).toBe(0);
  });
});
