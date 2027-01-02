// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  connectLiveChannel,
  createEmbeddedPicker,
  createReporter,
  findPicked,
  isAppMessage,
  overlayMessage,
  pickedFrom,
  readScroll,
  saveScroll,
  selectorFor,
  watchPageUrl,
  type LiveReport,
} from "./page";
import type { PageToApp } from "./protocol";

afterEach(() => {
  document.body.innerHTML = "";
});

describe("live preview picker", () => {
  it("builds a short selector that stops at an id", () => {
    document.body.innerHTML = `<main id="app"><ul class="menu list extra"><li>A</li><li>B</li></ul></main>`;
    const b = document.querySelectorAll("li")[1];
    expect(selectorFor(b)).toBe("main#app > ul.menu.list > li:nth-of-type(2)");
    expect(document.querySelector(selectorFor(b))).toBe(b);
  });

  it("finds the picked element again after a hot update moved it", () => {
    document.body.innerHTML = `<ul><li class="item">Latte</li><li class="item">Mocha</li></ul>`;
    const picked = pickedFrom(document.querySelectorAll("li")[1], "/");
    // A new item above shifts it: same content wins over the old position.
    document.body.innerHTML = `<ul><li class="item">New</li><li class="item">Latte</li><li class="item">Mocha</li></ul>`;
    expect(findPicked(picked, document, "/")?.textContent).toBe("Mocha");
  });

  it("falls back to position when the content itself changed, and not on another route", () => {
    document.body.innerHTML = `<h1 class="t">Hello</h1>`;
    const picked = pickedFrom(document.querySelector("h1")!, "/");
    document.body.innerHTML = `<h1 class="t">Hello there</h1>`;
    expect(findPicked(picked, document, "/")?.textContent).toBe("Hello there");
    expect(findPicked(picked, document, "/other")).toBeNull();
    document.body.innerHTML = `<p>gone</p>`;
    expect(findPicked(picked, document, "/")).toBeNull();
  });
});

describe("embedded picker (the app's preview panel)", () => {
  it("updates the address on navigation without a polling delay", () => {
    const navigation = Object.assign(new EventTarget(), { oncurrententrychange: null });
    vi.stubGlobal("navigation", navigation);
    const poll = vi.spyOn(window, "setInterval");
    try {
      const post = vi.fn();
      const picker = createEmbeddedPicker(post);
      watchPageUrl(picker.checkUrl);
      history.pushState({}, "", "/cart");
      navigation.dispatchEvent(new Event("currententrychange"));
      expect(post).toHaveBeenCalledWith(
        expect.objectContaining({ type: "gg-embed:url", url: location.href }),
      );
      expect(poll).not.toHaveBeenCalled();
    } finally {
      history.replaceState({}, "", "/");
      poll.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("only answers GG Coder's own window framing the page", () => {
    const parent = {} as Window;
    expect(isAppMessage(parent, "tauri://localhost", parent)).toBe(true);
    expect(isAppMessage(parent, "http://tauri.localhost", parent)).toBe(true);
    expect(isAppMessage(parent, "https://evil.example", parent)).toBe(false);
    expect(isAppMessage({} as Window, "tauri://localhost", parent)).toBe(false);
    expect(isAppMessage(null, "tauri://localhost", parent)).toBe(false);
  });

  it("says where it is, and picks on click without the page seeing it, staying in pick mode", () => {
    document.body.innerHTML = `<main><button class="pay">Pay $48</button></main>`;
    const sent: PageToApp[] = [];
    const picker = createEmbeddedPicker((m) => sent.push(m));
    picker.receive({ type: "gg-embed:hello" });
    expect(sent[0]).toMatchObject({ type: "gg-embed:url", url: location.href });

    const button = document.querySelector("button")!;
    let pageClicks = 0;
    button.addEventListener("click", () => pageClicks++);
    picker.receive({ type: "gg-embed:picking", on: true });
    expect(document.documentElement.classList.contains("gg-live-picking")).toBe(true);
    button.click();
    expect(pageClicks).toBe(0);
    expect(sent.some((m) => m.type === "gg-embed:picking" && !m.on)).toBe(false);
    expect(sent[sent.length - 1]).toMatchObject({
      type: "gg-embed:picked",
      url: location.href,
      element: { tag: "button", text: "Pay $48", selector: "main > button.pay" },
    });
    // Still picking: the next click picks again instead of reaching the page.
    expect(document.documentElement.classList.contains("gg-live-picking")).toBe(true);
    button.click();
    expect(pageClicks).toBe(0);
    picker.receive({ type: "gg-embed:picking", on: false });
    button.click();
    expect(pageClicks).toBe(1);
  });

  it("leaves pick mode on Escape and tells the app", () => {
    const sent: PageToApp[] = [];
    const picker = createEmbeddedPicker((m) => sent.push(m));
    picker.receive({ type: "gg-embed:picking", on: true });
    expect(sent).toEqual([]);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(sent).toEqual([{ type: "gg-embed:picking", on: false }]);
  });
});

describe("embedded zoom", () => {
  it("hands pinch and ⌘/Ctrl+scroll to the app once connected; a plain scroll stays the page's", () => {
    const sent: PageToApp[] = [];
    const picker = createEmbeddedPicker((m) => sent.push(m));
    const wheel = (init: WheelEventInit) => {
      const e = new WheelEvent("wheel", { cancelable: true, clientX: 40, clientY: 30, ...init });
      window.dispatchEvent(e);
      return e.defaultPrevented;
    };
    // Not connected: nothing goes to an app.
    wheel({ deltaY: -10, ctrlKey: true });
    expect(sent).toEqual([]);
    picker.receive({ type: "gg-embed:hello" });
    sent.length = 0;
    expect(wheel({ deltaY: 10 })).toBe(false);
    expect(sent).toEqual([]);
    expect(wheel({ deltaY: -10, ctrlKey: true })).toBe(true);
    expect(sent).toEqual([{ type: "gg-embed:zoom", factor: Math.exp(0.1), x: 40, y: 30 }]);
  });
});

describe("staying current", () => {
  it("keeps the scroll spot across a reload, separately for the page and its frames", () => {
    const store = window.sessionStorage;
    saveScroll(store, "/a?x=1", true, 0, 640, 1000);
    expect(readScroll(store, "/a?x=1", true, 2000)).toEqual({ x: 0, y: 640 });
    expect(readScroll(store, "/a?x=1", false, 2000)).toBeNull();
    expect(readScroll(store, "/b", true, 2000)).toBeNull();
    // A spot from long ago is not this reload's.
    expect(readScroll(store, "/a?x=1", true, 60_000)).toBeNull();
  });

  it("reads Vite's and Next's error overlays, and ignores Next's dev badge", () => {
    expect(overlayMessage()).toBeNull();
    const badge = document.createElement("nextjs-portal");
    badge.attachShadow({ mode: "open" }).innerHTML = "<div>N</div>";
    document.body.appendChild(badge);
    expect(overlayMessage()).toBeNull();

    const next = document.createElement("nextjs-portal");
    next.attachShadow({ mode: "open" }).innerHTML =
      `<div data-nextjs-dialog><p id="nextjs__container_errors_desc">Module not found: './Nav'</p></div>`;
    document.body.appendChild(next);
    expect(overlayMessage()).toBe("Module not found: './Nav'");
    document.body.innerHTML = "";

    const vite = document.createElement("vite-error-overlay");
    vite.attachShadow({ mode: "open" }).innerHTML =
      `<div class="window"><pre class="message">[plugin:vite:react-babel] Unexpected token</pre></div>`;
    document.body.appendChild(vite);
    expect(overlayMessage()).toBe("[plugin:vite:react-babel] Unexpected token");
  });

  it("reports errors as one capped line, not repeated or too often", () => {
    const sent: LiveReport[] = [];
    let t = 0;
    const report = createReporter(
      (r) => sent.push(r),
      () => t,
    );
    expect(report("error", "TypeError:\n  boom", "/")).toBe(true);
    t = 2500;
    expect(report("error", "TypeError: boom", "/")).toBe(false);
    t = 2600;
    expect(report("error", "x".repeat(900), "/")).toBe(true);
    t = 3000;
    expect(report("error", "another", "/")).toBe(false);
    expect(sent.map((r) => r.message.length)).toEqual(["TypeError: boom".length, 300]);
    expect(sent[0]).toEqual({ kind: "error", message: "TypeError: boom", page: "/" });
  });

  it("reloads when GG says so, and passes it on to the page's other frames", () => {
    const sources: FakeSource[] = [];
    class FakeSource {
      listeners = new Map<string, () => void>();
      closed = false;
      constructor(public url: string) {
        sources.push(this);
      }
      addEventListener(type: string, fn: () => void) {
        this.listeners.set(type, fn);
      }
      close() {
        this.closed = true;
      }
    }
    const posted: unknown[] = [];
    const reload = vi.fn();
    const stop = connectLiveChannel({
      reload,
      EventSourceCtor: FakeSource as unknown as typeof EventSource,
      BroadcastChannelCtor: class {
        addEventListener() {}
        postMessage(m: unknown) {
          posted.push(m);
        }
        close() {}
      } as unknown as typeof BroadcastChannel,
    });
    expect(sources).toHaveLength(1);
    expect(sources[0]!.url).toBe("/__gg_live/events");
    sources[0]!.listeners.get("reload")!();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(posted).toEqual(["reload"]);
    stop();
    expect(sources[0]!.closed).toBe(true);
  });

  it("closes the stream when leaving and restores it once from the page cache", () => {
    const open = vi.fn();
    const close = vi.fn();
    const stop = connectLiveChannel({
      reload: vi.fn(),
      EventSourceCtor: class {
        constructor() {
          open();
        }
        addEventListener() {}
        close = close;
      } as unknown as typeof EventSource,
    });
    try {
      window.dispatchEvent(new PageTransitionEvent("pageshow"));
      expect(open).toHaveBeenCalledTimes(1);
      window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
      expect(close).toHaveBeenCalledTimes(1);
      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
      expect(open).toHaveBeenCalledTimes(2);
    } finally {
      stop();
    }
    expect(close).toHaveBeenCalledTimes(2);
  });

  it("keeps listening and can become leader after a canceled reload", async () => {
    vi.useFakeTimers();
    const reload = vi.fn();
    const opened = vi.fn();
    let takeLock!: () => Promise<void>;
    const messages = new EventTarget();
    const stop = connectLiveChannel({
      reload,
      EventSourceCtor: class {
        constructor() {
          opened();
        }
        addEventListener() {}
        close() {}
      } as unknown as typeof EventSource,
      locks: {
        request: (_key: string, take: () => Promise<void>) => {
          takeLock = take;
          return new Promise(() => {});
        },
      } as unknown as LockManager,
      BroadcastChannelCtor: class {
        addEventListener = messages.addEventListener.bind(messages);
        close() {}
      } as unknown as typeof BroadcastChannel,
    });
    try {
      for (let n = 0; n < 2; n++) {
        messages.dispatchEvent(new MessageEvent("message", { data: "reload" }));
      }
      expect(reload).toHaveBeenCalledTimes(2);
      const released = takeLock();
      expect(opened).not.toHaveBeenCalled();
      vi.advanceTimersByTime(300);
      expect(opened).toHaveBeenCalledTimes(1);
      stop();
      await released;
    } finally {
      stop();
      vi.useRealTimers();
    }
  });

  it("follows the leader's reloads without a connection of its own", async () => {
    const reload = vi.fn();
    let deliver: ((e: { data: unknown }) => void) | null = null;
    const opened = vi.fn();
    let takeLock!: () => Promise<void>;
    const stop = connectLiveChannel({
      reload,
      EventSourceCtor: class {
        constructor() {
          opened();
        }
        addEventListener() {}
        close() {}
      } as unknown as typeof EventSource,
      locks: {
        request: (_key: string, take: () => Promise<void>) => {
          takeLock = take;
          return new Promise(() => {});
        },
      } as unknown as LockManager,
      BroadcastChannelCtor: class {
        addEventListener(_t: string, fn: (e: { data: unknown }) => void) {
          deliver = fn;
        }
        postMessage() {}
        close() {}
      } as unknown as typeof BroadcastChannel,
    });
    await Promise.resolve();
    expect(opened).not.toHaveBeenCalled();
    deliver!({ data: "reload" });
    expect(reload).toHaveBeenCalledTimes(1);
    const released = takeLock();
    expect(opened).not.toHaveBeenCalled();
    stop();
    await released;
  });
});

it("marks by keyboard and rejects a replaced target at the same selector", () => {
  document.body.innerHTML = "<button>Save</button>";
  const sent: PageToApp[] = [];
  const picker = createEmbeddedPicker((m) => sent.push(m));
  picker.receive({ type: "gg-embed:picking", on: true });
  const button = document.querySelector("button")!;
  button.focus();
  for (const key of ["ArrowRight", "ArrowDown", "Enter"])
    button.dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey: true, bubbles: true }));
  picker.receive({ type: "gg-embed:picking", on: false });
  const msg = sent[0];
  if (msg.type !== "gg-embed:picked" || !msg.placement) throw Error("no mark");
  expect(msg.placement.box).toMatchObject({ width: 12, height: 12 });
  const pins = [{ ...msg.element, ...msg.placement, id: 1 }];
  button.textContent = "Delete";
  picker.receive({ type: "gg-embed:marks", pins, active: 1, reveal: false });
  expect(sent[1]).toEqual({ type: "gg-embed:checked", checks: [{ id: 1, moved: true }] });
  picker.receive({ type: "gg-embed:marks", pins: [], active: null, reveal: false });
});

it("hiding browser chat returns clicks and the context menu to the page until restored", () => {
  document.body.innerHTML = "<button>Save</button>";
  const host = document.createElement("gg-live-preview");
  const button = document.querySelector("button")!;
  const post = vi.fn();
  const picker = createEmbeddedPicker(post, host);
  picker.receive({ type: "gg-embed:picking", on: true });
  picker.setHidden(true);
  expect(post).toHaveBeenCalledWith({ type: "gg-embed:picking", on: false });
  post.mockClear();
  const rightClick = () =>
    button.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  button.click();
  expect(rightClick()).toBe(true);
  expect(post).not.toHaveBeenCalled();
  picker.setHidden(false);
  expect(rightClick()).toBe(false);
  expect(post).toHaveBeenCalledWith(expect.objectContaining({ type: "gg-embed:picked" }));
});
