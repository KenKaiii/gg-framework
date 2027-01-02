// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./agent", () => ({ readChatImage: vi.fn() }));

import { readChatImage } from "./agent";
import { beginImageRequest, fitBox, ImageViewerHost, openImage } from "./ImageViewer";

const SRC = "data:image/png;base64,iVBORw0KGgo=";

afterEach(() => {
  fireEvent.keyDown(window, { key: "Escape" });
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.mocked(readChatImage).mockReset();
});

/** jsdom never decodes images: one that "loads" at a given natural size. */
function stubImageSize(width: number, height: number): void {
  vi.stubGlobal(
    "Image",
    class {
      naturalWidth = width;
      naturalHeight = height;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_: string) {
        queueMicrotask(() => this.onload?.());
      }
    },
  );
}

function setup(): HTMLButtonElement {
  render(
    <>
      <button type="button" aria-label="thumb">
        <img src={SRC} alt="" />
      </button>
      <ImageViewerHost />
    </>,
  );
  return screen.getByRole("button", { name: "thumb" }) as HTMLButtonElement;
}

describe("ImageViewer", () => {
  it("shows the image in the app, hiding its thumbnail while open", async () => {
    vi.useFakeTimers();
    const thumb = setup();
    thumb.focus();
    act(() => openImage(SRC, thumb, "A screenshot"));
    // The size comes from the image; jsdom never loads it, so the probe errors to a default.
    await act(async () => {
      await vi.runOnlyPendingTimersAsync();
    });
    expect(screen.getByRole("dialog", { name: "A screenshot" })).toBeTruthy();

    fireEvent.keyDown(window, { key: "Escape" });
    // Shrinks back, then goes: the thumbnail shows again and gets focus back.
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(thumb.style.visibility).toBe("");
    expect(document.activeElement).toBe(thumb);
  });

  it("does not let a stale read or close animation dismiss the next picture", async () => {
    stubImageSize(640, 480);
    const thumb = setup();
    const pending = beginImageRequest();
    const animations: { onfinish?: () => void }[] = [];
    const before = HTMLElement.prototype.animate;
    HTMLElement.prototype.animate = () => {
      const animation = { onfinish: undefined };
      animations.push(animation);
      return animation as unknown as Animation;
    };
    try {
      await act(async () => openImage(SRC, thumb, "A"));
      expect(pending()).toBe(false);
      fireEvent.keyDown(window, { key: "Escape" });
      const finish = animations[animations.length - 1].onfinish!;
      await act(async () => openImage(SRC, thumb, "B"));
      act(() => finish());
      expect(screen.getByRole("dialog", { name: "B" })).toBeTruthy();
    } finally {
      HTMLElement.prototype.animate = before;
    }
  });

  it("closes from its own button and from a click on the backdrop", () => {
    vi.useFakeTimers();
    setup();
    act(() => openImage(SRC, null));
    fireEvent.click(screen.getByRole("button", { name: "Close image" }));
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(screen.queryByRole("dialog")).toBeNull();

    act(() => openImage(SRC, null));
    fireEvent.click(screen.getByRole("dialog"));
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("opens a preview's original file, at its own size, not the blurry preview", async () => {
    const FULL = "data:image/png;base64,FULLSIZE";
    vi.mocked(readChatImage).mockResolvedValue(FULL);
    stubImageSize(600, 400);
    const thumb = setup();
    await act(async () => {
      openImage(SRC, thumb, "Screenshot", "/p/.gg/shots/shot.png");
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(readChatImage).toHaveBeenCalledWith("/p/.gg/shots/shot.png");
    const img = document.querySelector<HTMLImageElement>(".imgview-img");
    expect(img?.getAttribute("src")).toBe(FULL);
    expect(img?.style.width).toBe("600px");
  });

  it("falls back to the preview when the original can't be read", async () => {
    vi.mocked(readChatImage).mockResolvedValue(null);
    stubImageSize(480, 300);
    setup();
    await act(async () => {
      openImage(SRC, null, "Screenshot", "/gone.png");
      await Promise.resolve();
      await Promise.resolve();
    });
    await vi.waitFor(() =>
      expect(document.querySelector(".imgview-img")?.getAttribute("src")).toBe(SRC),
    );
  });

  it("never enlarges a picture past its own pixels (that blurs it), only shrinks to fit", () => {
    expect(fitBox(300, 200)).toMatchObject({ width: 300, height: 200 });
    const big = fitBox(4000, 2000);
    expect(big.width).toBe(window.innerWidth - 96);
    expect(big.width).toBeLessThan(4000);
  });
});

describe("image zoom", () => {
  async function open(): Promise<HTMLImageElement> {
    stubImageSize(800, 600);
    const thumb = setup();
    await act(async () => openImage(SRC, thumb, "Screenshot"));
    return screen.getByAltText<HTMLImageElement>("Screenshot");
  }

  it("anchors a trackpad pinch at the pointer, bounds scrolling, and fits again", async () => {
    const image = await open();
    const wheel = new WheelEvent("wheel", {
      ctrlKey: true,
      deltaY: -Math.log(2) * 100,
      clientX: 600,
      clientY: 400,
      bubbles: true,
      cancelable: true,
    });
    fireEvent(image, wheel);
    expect(wheel.defaultPrevented).toBe(true);
    expect(image.style.width).toBe("1600px");
    expect(parseFloat(image.style.left)).toBeCloseTo(2 * fitBox(800, 600).left - 600);
    fireEvent.wheel(image, { deltaX: -4000, deltaY: 4000 });
    expect(parseFloat(image.style.left)).toBe(48);
    expect(parseFloat(image.style.top)).toBe(window.innerHeight - 1200 - 48);
    fireEvent.keyDown(image, { key: "ArrowRight" });
    expect(parseFloat(image.style.left)).toBe(-16);
    fireEvent.click(screen.getByText("200%"));
    expect(image.style.width).toBe("800px");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Zoom out" }).disabled).toBe(true);
  });

  it("uses cumulative WebKit gesture scales and isolates keyboard zoom from the app", async () => {
    const image = await open();
    const appZoom = vi.fn();
    window.addEventListener("keydown", appZoom);
    try {
      for (const [type, scale] of [
        ["gesturestart", 1],
        ["gesturechange", 1.5],
        ["gesturechange", 2],
        ["gestureend", 2],
      ] as const) {
        const event = Object.assign(new Event(type, { bubbles: true, cancelable: true }), {
          scale,
        });
        fireEvent(image, event);
        expect(event.defaultPrevented).toBe(true);
      }
      expect(image.style.width).toBe("1600px");
      fireEvent.keyDown(image, { key: "=", metaKey: true });
      expect(image.style.width).toBe("2400px");
      fireEvent.keyDown(image, { key: "0", ctrlKey: true });
      expect(image.style.width).toBe("800px");
      expect(appZoom).not.toHaveBeenCalled();
      fireEvent.doubleClick(image);
      expect(image.style.width).toBe("1600px");
      fireEvent.doubleClick(image);
      expect(image.style.width).toBe("800px");
    } finally {
      window.removeEventListener("keydown", appZoom);
    }
  });
});
