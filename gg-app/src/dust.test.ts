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

  it("fills a pill in a modal, which portals outside .studio (regression)", () => {
    stubReducedMotion(true);
    document.body.insertAdjacentHTML(
      "beforeend",
      `<div class="modal-backdrop"><div class="modal"><button class="cs-pill" type="button">Add</button></div></div>`,
    );
    uninstall = installDust(document);
    const pill = document.querySelector<HTMLButtonElement>(".modal .cs-pill")!;
    pill.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
    expect(dustLevel(pill)).toBe(1);
  });

  it("fills the What's new window's keys, which sit outside .studio (regression)", () => {
    stubReducedMotion(true);
    document.body.insertAdjacentHTML(
      "beforeend",
      `<div class="whatsnew-window"><button class="wn-close" data-dust="" type="button">x</button></div>`,
    );
    uninstall = installDust(document);
    const close = document.querySelector<HTMLButtonElement>(".wn-close")!;
    close.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
    expect(dustLevel(close)).toBe(1);
  });

  it("clears a previous install's canvases, so a key held then doesn't stay dusted (regression)", () => {
    stubReducedMotion(true);
    const [plain] = keys();
    const stale = document.createElement("canvas");
    stale.className = "dust";
    plain!.prepend(stale);
    uninstall = installDust(document);
    expect(plain!.querySelector(":scope > canvas.dust")).toBeNull();
    plain!.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
    expect(plain!.querySelectorAll(":scope > canvas.dust")).toHaveLength(1);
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

  it("reads an entire batch of held keys before inserting a canvas", async () => {
    stubReducedMotion(true);
    uninstall = installDust(document);
    const host = document.querySelector(".studio")!;
    const first = keys()[1]!.cloneNode(false) as HTMLButtonElement;
    const second = first.cloneNode(false) as HTMLButtonElement;
    const before: boolean[] = [];
    vi.spyOn(second, "offsetWidth", "get").mockImplementation(() => {
      before.push(first.querySelector("canvas") === null);
      return 42;
    });
    host.append(first, second);
    await Promise.resolve();
    expect(before).toEqual([true]);
    expect(first.querySelector("canvas.dust")).not.toBeNull();
    expect(dustLevel(second)).toBe(1.4);
  });

  it("fills added session rows without measuring the current row again", async () => {
    stubReducedMotion(true);
    uninstall = installDust(document);
    const current = keys()[1]!;
    const measured = vi.spyOn(current, "offsetWidth", "get");
    current.insertAdjacentHTML(
      "afterend",
      `<button class="srow">Other</button><button class="srow" aria-current="true">New</button>`,
    );
    await Promise.resolve();
    expect(dustLevel(document.querySelector<HTMLElement>(".srow[aria-current]")!)).toBe(1.4);
    expect(measured).not.toHaveBeenCalled();
  });

  it("animates the sweep, then only repaints a stationary hover when the grain changes", () => {
    stubReducedMotion(false);
    const clearRect = vi.fn();
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue({
      setTransform: vi.fn(),
      clearRect,
      fillRect: vi.fn(),
    } as unknown as CanvasRenderingContext2D);
    const raf = vi.spyOn(window, "requestAnimationFrame").mockReturnValue(1);
    uninstall = installDust(document);
    const [plain] = keys();
    plain!.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
    expect(raf).toHaveBeenCalled();
    expect(dustLevel(plain!)).toBe(0);
    const frame = raf.mock.calls[0]![0];
    const start = Math.ceil(performance.now() / 125) * 125;
    for (let i = 1; i <= 20; i++) frame(start + i * 100);
    clearRect.mockClear();
    frame(start + 2016);
    expect(clearRect).not.toHaveBeenCalled();
    frame(start + 2125);
    expect(clearRect).toHaveBeenCalledOnce();
    plain!.dispatchEvent(new PointerEvent("pointerout", { bubbles: true }));
    for (let i = 1; i <= 20; i++) frame(start + 2125 + i * 100);
  });

  it("fills a question option picked by key, with no pointer (regression)", async () => {
    stubReducedMotion(true);
    document.body.insertAdjacentHTML(
      "beforeend",
      `<div class="studio"><button type="button" role="checkbox" aria-checked="false" data-dust="">Tests</button></div>`,
    );
    uninstall = installDust(document);
    const option = document.querySelector<HTMLButtonElement>('[role="checkbox"]')!;
    option.setAttribute("aria-checked", "true");
    await new Promise((r) => setTimeout(r, 0));
    expect(dustLevel(option)).toBe(1.4);
  });
});
