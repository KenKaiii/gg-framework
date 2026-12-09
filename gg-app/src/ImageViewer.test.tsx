// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./agent", () => ({ readChatImage: vi.fn() }));

import { readChatImage } from "./agent";
import { fitBox, ImageViewerHost, openImage } from "./ImageViewer";

const SRC = "data:image/png;base64,iVBORw0KGgo=";

afterEach(() => {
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
