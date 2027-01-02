// @vitest-environment jsdom
import { StrictMode } from "react";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WallpaperMotion } from "./WallpaperMotion";
import { DEFAULT_LOOK, previewAppearance } from "./appearance";

const root = document.documentElement;
const media = new EventTarget();
let focused: boolean;
let hidden: boolean;
let reduced: boolean;
const fetchClip = vi.fn(async () => ({ ok: true, blob: async () => new Blob() }));
const revoke = vi.fn();

beforeEach(() => {
  focused = true;
  hidden = reduced = false;
  vi.useFakeTimers();
  vi.spyOn(document, "hasFocus").mockImplementation(() => focused);
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
  vi.stubGlobal("matchMedia", () => Object.assign(media, { matches: reduced }));
  vi.stubGlobal("fetch", fetchClip);
  vi.stubGlobal(
    "URL",
    class extends URL {
      static createObjectURL = () => "blob:scene";
      static revokeObjectURL = revoke;
    },
  );
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(async function (
    this: HTMLMediaElement,
  ) {
    Object.defineProperty(this, "paused", { configurable: true, value: false });
  });
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    Object.defineProperty(this, "paused", { configurable: true, value: true });
  });
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  previewAppearance();
  delete root.dataset.live;
  delete root.dataset.drift;
  delete root.dataset.resizing;
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const advance = (ms = 150) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

it("decodes one loop, pauses it on blur, resize and idle, and releases it when hidden", async () => {
  root.dataset.live = "koi-pond";
  const { container } = render(
    <StrictMode>
      <WallpaperMotion />
    </StrictMode>,
  );
  await advance();
  const video = container.querySelector("video")!;
  expect(fetchClip).toHaveBeenCalledExactlyOnceWith("/backgrounds/koi-pond.mp4", expect.anything());
  expect(video.paused).toBe(false);
  expect(video.muted && video.loop && video.playsInline).toBe(true);
  focused = false;
  act(() => {
    window.dispatchEvent(new Event("blur"));
  });
  expect(video.paused).toBe(true);
  focused = true;
  act(() => {
    window.dispatchEvent(new Event("focus"));
  });
  await advance();
  expect(video.paused).toBe(false);
  await act(async () => {
    root.dataset.resizing = "";
  });
  expect(video.paused).toBe(true);
  await act(async () => {
    delete root.dataset.resizing;
  });
  await advance();
  expect(video.paused).toBe(false);
  await advance(60_000);
  expect(root.hasAttribute("data-wallpaper-idle")).toBe(true);
  expect(video.paused).toBe(true);
  act(() => {
    window.dispatchEvent(new Event("keydown"));
  });
  await advance();
  expect(video.paused).toBe(false);
  expect(fetchClip).toHaveBeenCalledTimes(1);
  hidden = true;
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(container.querySelector("video")).toBeNull();
  expect(video.hasAttribute("src")).toBe(false);
  expect(revoke).toHaveBeenCalledExactlyOnceWith("blob:scene");
});

it("holds the poster until the first frame and fades out the visible frame, not the poster", async () => {
  previewAppearance({ ...DEFAULT_LOOK, wallpaper: "koi-pond" });
  const { container } = render(
    <div className="app">
      <WallpaperMotion />
    </div>,
  );
  const video = container.querySelector("video")!;
  const request = vi.fn((_show: () => void) => 1);
  const cancel = vi.fn();
  Object.assign(video, { requestVideoFrameCallback: request, cancelVideoFrameCallback: cancel });
  await advance();
  expect(video.paused).toBe(false);
  act(() => {
    video.dispatchEvent(new Event("playing"));
  });
  expect(video.parentElement!.style.opacity).toBe("0");
  const [show] = request.mock.calls[0]!;
  act(() => show());
  expect(video.parentElement!.style.opacity).toBe("1");

  Object.defineProperties(video, {
    readyState: { value: HTMLMediaElement.HAVE_CURRENT_DATA },
    videoWidth: { value: 1152 },
    videoHeight: { value: 720 },
  });
  const drawImage = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage } as never);
  const fade = { onfinish: () => {}, oncancel: () => {} };
  const app = container.querySelector(".app")!;
  Object.assign(app, { getAnimations: () => [] });
  const computed = window.getComputedStyle;
  vi.spyOn(window, "getComputedStyle").mockImplementation((el) => computed(el));
  const prepend = app.prepend.bind(app);
  vi.spyOn(app, "prepend").mockImplementation((layer) => {
    Object.assign(layer, { getAnimations: () => [fade] });
    prepend(layer);
  });
  act(() => previewAppearance({ ...DEFAULT_LOOK, wallpaper: "honu-lagoon" }));
  expect(drawImage).toHaveBeenCalledExactlyOnceWith(video, 0, 0);
  expect(app.querySelector(".scene-out canvas")).toMatchObject({ width: 1152, height: 720 });
  expect(app.querySelector<HTMLElement>(":scope > .scene-live")!.style.opacity).toBe("0");
  expect(cancel).toHaveBeenCalledWith(1);
  fade.onfinish();
  expect(app.querySelector(".scene-out")).toBeNull();
});

it("never fetches paused, reduced, unfocused or superseded previews", async () => {
  reduced = true;
  root.dataset.live = "honu-lagoon";
  const { container } = render(<WallpaperMotion />);
  await advance();
  expect(container.querySelector("video")).toBeNull();
  focused = false;
  reduced = false;
  act(() => {
    window.dispatchEvent(new Event("blur"));
    media.dispatchEvent(new Event("change"));
  });
  await advance();
  focused = true;
  act(() => {
    window.dispatchEvent(new Event("focus"));
  });
  await act(async () => {
    previewAppearance({ ...DEFAULT_LOOK, wallpaper: "honu-lagoon", motion: false });
  });
  await advance();
  expect(fetchClip).not.toHaveBeenCalled();
  await act(async () => {
    previewAppearance({ ...DEFAULT_LOOK, wallpaper: "fireflies" });
  });
  await advance();
  expect(fetchClip).toHaveBeenCalledExactlyOnceWith(
    "/backgrounds/fireflies.mp4",
    expect.anything(),
  );
  reduced = true;
  act(() => {
    media.dispatchEvent(new Event("change"));
  });
  expect(container.querySelector("video")).toBeNull();
  expect(revoke).toHaveBeenCalledTimes(1);
});

it("uses only the image for drift and rests it after one quiet minute", async () => {
  root.dataset.drift = "";
  const { container } = render(<WallpaperMotion />);
  await advance(45_000);
  act(() => {
    window.dispatchEvent(new Event("pointermove"));
  });
  await advance(30_000);
  expect(root.hasAttribute("data-wallpaper-idle")).toBe(false);
  await advance(30_000);
  expect(root.hasAttribute("data-wallpaper-idle")).toBe(true);
  expect(container.querySelector("video")).toBeNull();
  expect(fetchClip).not.toHaveBeenCalled();
});
