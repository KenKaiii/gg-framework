// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./agent", () => ({ openUrl: vi.fn(async () => {}) }));

import { AppPreview, PreviewActivity, type PickedOnPage } from "./AppPreview";
import { openUrl } from "./agent";
import type { AppPreview as Preview } from "./useAppPreview";
import { isDragRegion } from "./title-bar";

afterEach(cleanup);

const LIVE_STATUS = {
  running: true,
  url: "http://localhost:4100/",
  target: "http://localhost:5173/",
};
const PAGES = [
  { route: "/", name: "Home", group: "", file: "src/app/page.tsx" },
  { route: "/cart", name: "Cart", group: "Checkout", file: "src/app/cart/page.tsx" },
  { route: "/checkout", name: "Checkout", group: "Checkout", file: "src/app/checkout/page.tsx" },
];

function preview(over: Partial<Preview> = {}): Preview {
  return {
    open: true,
    opens: 0,
    setOpen: vi.fn(),
    hide: vi.fn(),
    toggle: vi.fn(),
    width: null,
    setWidth: vi.fn(),
    phase: "off",
    status: null,
    pages: [],
    devCommand: "pnpm dev",
    stack: null,
    appDir: "",
    error: null,
    startLog: [],
    marks: {},
    updates: {},
    start: vi.fn(),
    disconnect: vi.fn(),
    ...over,
  };
}

function show(p: Preview, overlay = false) {
  const onClose = vi.fn();
  const onPick = vi.fn<(picked: PickedOnPage) => void>();
  render(
    <AppPreview preview={p} project="shop" overlay={overlay} onClose={onClose} onPick={onPick} />,
  );
  return { onClose, onPick };
}

describe("AppPreview empty states", () => {
  it("offers to start the dev server, with no more than a title and the key", () => {
    const p = preview();
    show(p);
    expect(screen.getByRole("heading", { name: "shop isn't running" })).toBeTruthy();
    expect(screen.queryByText("pnpm dev")).toBeNull();
    expect(document.querySelector(".pv-empty p")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Start dev server" }));
    expect(p.start).toHaveBeenCalled();
  });

  it("shows what GG runs while starting, and why a start failed", () => {
    show(preview({ phase: "starting", startLog: ["$ pnpm dev"] }));
    expect(screen.getByRole("log").textContent).toContain("$ pnpm dev");
    cleanup();
    show(preview({ phase: "off", error: "It didn't start. The chat says why." }));
    expect(screen.getByRole("alert").textContent).toBe("It didn't start. The chat says why.");
  });

  it("restarts a stopped server, and closes when there's nothing to show", () => {
    const p = preview({ phase: "stopped", status: { ...LIVE_STATUS, up: false } });
    show(p);
    fireEvent.click(screen.getByRole("button", { name: "Restart" }));
    expect(p.start).toHaveBeenCalled();
    cleanup();
    const { onClose } = show(preview({ phase: "none" }));
    expect(screen.getByRole("heading", { name: "Nothing to preview in shop" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close the preview" }));
    expect(onClose).toHaveBeenCalled();
  });

  it("explains an https dev server", () => {
    show(preview({ phase: "error", error: "Your dev server runs on https." }));
    expect(screen.getByText("Your dev server runs on https.")).toBeTruthy();
  });

  it("over the chat, goes back on Escape", () => {
    const { onClose } = show(preview(), true);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });
});

describe("AppPreview live", () => {
  const live = (over: Partial<Preview> = {}) =>
    preview({ phase: "live", status: LIVE_STATUS, pages: PAGES, ...over });

  it("frames the page through the proxy, with every page as a tab", () => {
    show(live());
    expect(screen.queryByRole("button", { name: "Compare proofs" })).toBeNull();
    const frame = screen.getByTitle("Home, your app's page") as HTMLIFrameElement;
    expect(frame.getAttribute("src")).toBe("http://localhost:4100/");
    expect(frame.getAttribute("sandbox")).not.toContain("allow-top-navigation");
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual(["Home", "Cart", "Checkout"]);
    expect(tabs[0].getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText("Checkout", { selector: ".pv-glabel" })).toBeTruthy();
  });

  // Regression: thumbnails started loading mid-scroll, and each one boots the
  // whole app on the thread that paints the strip, so the scroll stuttered.
  it("loads thumbnails one at a time, and none while the strip is scrolling", async () => {
    vi.useFakeTimers();
    try {
      show(live());
      await act(async () => {});
      const thumbs = () => document.querySelectorAll(".pv-strip iframe");
      expect(thumbs()).toHaveLength(1);
      const strip = document.getElementById("pv-strip")!;
      fireEvent.scroll(strip);
      act(() => {
        fireEvent.load(thumbs()[0]);
      });
      expect(thumbs()).toHaveLength(1);
      act(() => {
        fireEvent.scroll(strip);
        vi.advanceTimersByTime(150);
      });
      expect(thumbs()).toHaveLength(1);
      act(() => {
        vi.advanceTimersByTime(300);
      });
      expect(thumbs()).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("unloads offscreen thumbnails after scrolling, even if one is still loading", () => {
    vi.useFakeTimers();
    let report!: (shown: string[], hidden: string[]) => void;
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(callback: (entries: Partial<IntersectionObserverEntry>[]) => void) {
          report = (shown, hidden) =>
            callback(
              [...shown, ...hidden].map((route) => ({
                target: document.querySelector(`[data-route="${route}"]`)!,
                isIntersecting: shown.includes(route),
              })),
            );
        }
        observe() {}
        disconnect() {}
      },
    );
    try {
      show(live());
      const thumbs = () =>
        Array.from(document.querySelectorAll(".pv-thumb iframe"), (node) =>
          node.getAttribute("src"),
        );
      act(() => report(["/", "/cart"], []));
      expect(thumbs()).toEqual([LIVE_STATUS.url]);
      fireEvent.scroll(document.getElementById("pv-strip")!);
      act(() => report(["/checkout"], ["/", "/cart"]));
      expect(thumbs()).toEqual([LIVE_STATUS.url]);
      act(() => vi.advanceTimersByTime(300));
      expect(thumbs()).toEqual([LIVE_STATUS.url + "checkout"]);
      act(() => report(["/cart"], ["/checkout"]));
      expect(thumbs()).toEqual([LIVE_STATUS.url + "cart"]);
      fireEvent.click(screen.getByRole("button", { name: "Hide the page strip" }));
      act(() => {
        report(["/"], []);
        vi.advanceTimersByTime(9000);
      });
      expect(thumbs()).toEqual([]);
      fireEvent.click(screen.getByRole("button", { name: "Show the page strip" }));
      act(() => report(["/"], []));
      expect(thumbs()).toEqual([LIVE_STATUS.url]);
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it("refreshes edited thumbnails without a page script but keeps connected ones", () => {
    vi.useFakeTimers();
    try {
      const view = (revision: number) => (
        <AppPreview
          preview={live({ updates: { "/": revision } })}
          project="shop"
          overlay={false}
          onClose={vi.fn()}
          onPick={vi.fn()}
        />
      );
      const { rerender } = render(view(0));
      const thumb = () => document.querySelector<HTMLIFrameElement>(".pv-thumb iframe")!;
      const first = thumb();
      const post = vi.spyOn(first.contentWindow!, "postMessage");
      rerender(view(1));
      expect(post).toHaveBeenCalledWith("gg-embed:check-live", "http://localhost:4100", [
        expect.anything(),
      ]);
      act(() => vi.advanceTimersByTime(300));
      expect(thumb()).not.toBe(first);
      const connected = thumb();
      const port = { onmessage: null as (() => void) | null, close: vi.fn() };
      vi.stubGlobal(
        "MessageChannel",
        class {
          port1 = port;
          port2 = {};
        },
      );
      rerender(view(2));
      port.onmessage!();
      act(() => vi.advanceTimersByTime(300));
      expect(thumb()).toBe(connected);
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it("keeps the app mounted across edits and closing the panel, but stops picking and thumbnails", () => {
    const view = (open: boolean, updates: Record<string, number> = {}) => (
      <AppPreview
        preview={live({ open, updates })}
        project="shop"
        overlay={false}
        onClose={vi.fn()}
        onPick={vi.fn()}
      />
    );
    const { rerender } = render(view(true));
    const frame = document.querySelector<HTMLIFrameElement>(".pv-frame")!;
    const post = vi.spyOn(frame.contentWindow!, "postMessage");
    const thumb = document.querySelector(".pv-thumb iframe");
    expect(thumb).toBeTruthy();
    rerender(view(true, { "/": 1 }));
    expect(document.querySelector(".pv-thumb iframe")).toBe(thumb);
    const pick = screen.getByRole("button", { name: "Pick an element" });
    fireEvent.click(pick);
    rerender(view(false));
    expect(post).toHaveBeenLastCalledWith(
      { type: "gg-embed:picking", on: false },
      "http://localhost:4100",
    );
    expect(document.querySelector(".pv-thumb iframe")).toBeNull();
    rerender(view(true));
    expect(pick.getAttribute("aria-pressed")).toBe("false");
    expect(document.querySelector(".pv-frame")).toBe(frame);
    expect(document.querySelector(".pv-thumb iframe")).toBeTruthy();
  });

  // Regression: rescaled on every frame of a window resize, WebKit left a stale
  // strip of the page (a line through it) until the scale changed again.
  it("repaints the page once at its final scale when a resize settles", () => {
    vi.useFakeTimers();
    try {
      show(live());
      const frame = screen.getByTitle("Home, your app's page") as HTMLIFrameElement;
      const exact = frame.style.transform;
      expect(exact).toMatch(/^scale\(/);
      act(() => {
        vi.advanceTimersByTime(170);
      });
      expect(frame.style.transform).not.toBe(exact);
      act(() => {
        vi.advanceTimersByTime(50);
      });
      expect(frame.style.transform).toBe(exact);
    } finally {
      vi.useRealTimers();
    }
  });

  it("opens pages from the strip with a click or the arrow keys", () => {
    show(live());
    fireEvent.click(screen.getByRole("tab", { name: "Cart" }));
    expect(screen.getByTitle("Cart, your app's page").getAttribute("src")).toBe(
      "http://localhost:4100/cart",
    );
    fireEvent.keyDown(screen.getByRole("tab", { name: "Cart" }), { key: "ArrowRight" });
    expect(screen.getByRole("tab", { name: "Checkout" }).getAttribute("aria-selected")).toBe(
      "true",
    );
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: "Checkout" }));
    fireEvent.keyDown(document.activeElement!, { key: "Home" });
    expect(screen.getByRole("tab", { name: "Home" }).getAttribute("aria-selected")).toBe("true");
  });

  it("marks pages the agent is editing or just updated", () => {
    show(live({ marks: { "/cart": "editing", "/checkout": "updated" } }));
    expect(screen.getByRole("tab", { name: /Cart/ }).textContent).toBe("CartEditing");
    expect(screen.getByRole("tab", { name: /Checkout/ }).textContent).toBe("CheckoutUpdated");
  });

  it("hands a picked element to the window, only from the framed page's own origin", () => {
    const { onPick } = show(live());
    const frame = screen.getByTitle("Home, your app's page") as HTMLIFrameElement;
    const post = vi.spyOn(frame.contentWindow!, "postMessage");
    fireEvent.click(screen.getByRole("button", { name: "Pick an element" }));
    expect(post).toHaveBeenCalledWith(
      { type: "gg-embed:picking", on: true },
      "http://localhost:4100",
    );
    const element = { selector: "main > h1", tag: "h1", text: "Hi", html: "<h1>Hi</h1>" };
    const send = (origin: string, source: Window | null) =>
      act(() => {
        window.dispatchEvent(
          new MessageEvent("message", {
            origin,
            source,
            data: { type: "gg-embed:picked", element, url: "http://localhost:4100/cart" },
          }),
        );
      });
    send("http://evil.test", frame.contentWindow);
    send("http://localhost:4100", window);
    expect(onPick).not.toHaveBeenCalled();
    send("http://localhost:4100", frame.contentWindow);
    expect(onPick).toHaveBeenCalledWith({
      element,
      url: "http://localhost:4100/cart",
      page: PAGES[1],
    });
    // Still picking, so the next element is one click away.
    expect(
      screen.getByRole("button", { name: "Pick an element" }).getAttribute("aria-pressed"),
    ).toBe("true");
  });

  it("opens the shown page in the browser and hides the strip", () => {
    show(live());
    fireEvent.click(screen.getByRole("button", { name: "Open in browser" }));
    expect(openUrl).toHaveBeenCalledWith("http://localhost:4100/");
    fireEvent.click(screen.getByRole("button", { name: "Hide the page strip" }));
    expect(screen.queryByRole("tablist")).toBeNull();
  });

  it("puts its tools in a row of their own, or in the title row's slot while open", () => {
    show(live());
    expect(screen.getByRole("toolbar", { name: "Preview" }).closest(".pv-bar")).toBeTruthy();
    cleanup();
    const host = document.createElement("div");
    document.body.appendChild(host);
    const view = (open: boolean) => (
      <AppPreview
        preview={live({ open })}
        project="shop"
        overlay={false}
        toolsHost={host}
        onClose={vi.fn()}
        onPick={vi.fn()}
      />
    );
    const { rerender } = render(view(true));
    expect(host.querySelector("[role=toolbar]")).toBeTruthy();
    expect(document.querySelector(".pv-bar")).toBeNull();
    rerender(view(false));
    expect(host.querySelector("[role=toolbar]")).toBeNull();
    host.remove();
  });

  it("zooms with its keys, ⌘/Ctrl+scroll and the page's pinch, and fits again", () => {
    show(live());
    const level = () => screen.getByRole("button", { name: /^Zoom \d+%/ }).textContent;
    // jsdom lays nothing out, so "fit" is the smallest scale.
    expect(level()).toBe("5%");
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(level()).toBe("10%");
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(level()).toBe("25%");
    fireEvent.click(screen.getByRole("button", { name: /Fit to the panel/ }));
    expect(level()).toBe("5%");
    const stage = document.getElementById("pv-stage")!;
    const wheel = new WheelEvent("wheel", { deltaY: -100, ctrlKey: true, cancelable: true });
    act(() => {
      stage.dispatchEvent(wheel);
    });
    expect(wheel.defaultPrevented).toBe(true);
    expect(level()).toBe("14%");
    const frame = screen.getByTitle("Home, your app's page") as HTMLIFrameElement;
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: "http://localhost:4100",
          source: frame.contentWindow,
          data: { type: "gg-embed:zoom", factor: 2, x: 10, y: 10 },
        }),
      );
    });
    expect(level()).toBe("27%");
    fireEvent.keyDown(stage, { key: "0", metaKey: true });
    expect(level()).toBe("5%");
  });

  it("moves the window from its empty space, but not from its pages or a zoomed stage", () => {
    show(live());
    const stage = document.getElementById("pv-stage")!;
    expect(isDragRegion([stage, document.body])).toBe(true);
    expect(isDragRegion([screen.getByTitle("Home, your app's page"), stage])).toBe(false);
    expect(isDragRegion([screen.getByRole("toolbar", { name: "Preview" })])).toBe(true);
    const row = document.querySelector(".pv-row")!;
    expect(isDragRegion([row])).toBe(true);
    expect(isDragRegion([document.getElementById("pv-strip")!])).toBe(false);
    expect(isDragRegion([row.querySelector(".pv-thumb")!, row])).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(isDragRegion([stage])).toBe(false);
  });

  it("resizes from the keyboard", () => {
    const slot = document.createElement("div");
    slot.className = "studio-aside";
    Object.assign(slot.dataset, { width: "600", min: "440", max: "700" });
    document.body.appendChild(slot);
    const widths: number[] = [];
    slot.addEventListener("gg-aside-width", (e) => widths.push((e as CustomEvent<number>).detail));
    const onClose = vi.fn();
    render(
      <AppPreview
        preview={live()}
        project="shop"
        overlay={false}
        onClose={onClose}
        onPick={vi.fn()}
      />,
      { container: slot },
    );
    const split = screen.getByRole("separator", { name: "Resize the preview" });
    expect(split.getAttribute("aria-valuenow")).toBe("600");
    fireEvent.keyDown(split, { key: "ArrowLeft" });
    fireEvent.keyDown(split, { key: "End" });
    fireEvent.keyDown(split, { key: "Home" });
    expect(widths).toEqual([624, 440, 700]);
    slot.remove();
  });

  it("offers to preview a desktop app's windows, and says what won't work", () => {
    const p = preview({ stack: { kind: "desktop", shell: "Electrobun" } });
    show(p);
    expect(screen.getByText(/Its Electrobun windows show here/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Preview its UI" }));
    expect(p.start).toHaveBeenCalled();
  });

  it("offers to run a phone app, and says plainly when a tool is missing", () => {
    const p = preview({
      stack: {
        kind: "mobile",
        framework: "Flutter",
        tools: { ios: true, android: false, idb: false },
      },
    });
    show(p);
    expect(screen.getByText(/view only/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Run on simulator" }));
    expect(p.start).toHaveBeenCalled();
  });

  it("offers to build a native app and to run a command-line app", () => {
    show(preview({ stack: { kind: "native", toolkit: "SwiftUI" } }));
    expect(screen.getByRole("button", { name: "Build and run" })).toBeTruthy();
    expect(screen.getByText(/opens in its own window/)).toBeTruthy();
    cleanup();
    show(preview({ stack: { kind: "cli", language: "Rust" } }));
    expect(screen.getByRole("button", { name: "Run it" })).toBeTruthy();
  });

  it("disconnects and hides from its tools", () => {
    const p = live();
    show(p);
    const key = screen.getByRole("button", { name: "Disconnect the preview" });
    // Not an ×: the tab row's × already closes the panel.
    expect(key.querySelector("svg")?.getAttribute("data-icon")).toBe("unlink");
    fireEvent.click(key);
    expect(p.disconnect).toHaveBeenCalledOnce();
  });

  it("shows no page strip for a single page", () => {
    show(live({ pages: [PAGES[0]] }));
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.queryByRole("button", { name: /page strip/ })).toBeNull();
  });

  it("puts the tabs on top, then a tools row with the app's address; the title row takes the tools", () => {
    const tabs = <div role="tablist" aria-label="Side panel" />;
    render(
      <AppPreview
        preview={live()}
        project="shop"
        overlay={false}
        tabs={tabs}
        onClose={vi.fn()}
        onPick={vi.fn()}
      />,
    );
    const panel = screen.getByRole("region", { name: "App preview" });
    const bar = screen.getByRole("toolbar", { name: "Preview" });
    expect(panel.querySelector(".sp-tools")).toBe(bar.closest(".pv-bar"));
    expect(
      screen.getByRole("tablist", { name: "Side panel" }).compareDocumentPosition(bar) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // The address the user's dev server answers on, not the proxy's.
    expect(panel.querySelector(".sp-meta")?.textContent).toBe("localhost:5173/");
    cleanup();
    const host = document.createElement("div");
    document.body.appendChild(host);
    render(
      <AppPreview
        preview={live({ open: true })}
        project="shop"
        overlay={false}
        toolsHost={host}
        tabs={tabs}
        onClose={vi.fn()}
        onPick={vi.fn()}
      />,
    );
    expect(host.querySelector("[role=toolbar] [aria-label='Reload page']")).toBeTruthy();
    // The tabs stay at the top of the panel.
    expect(
      screen.getByRole("region", { name: "App preview" }).querySelector("[role=tablist]"),
    ).toBeTruthy();
    host.remove();
  });
});

describe("PreviewActivity", () => {
  it("says the page updated, then gets out of the way", () => {
    vi.useFakeTimers();
    try {
      render(<PreviewActivity activity={{ state: "reloaded", at: 1 }} />);
      expect(screen.getByRole("status").textContent).toContain("Updated");
      act(() => {
        vi.advanceTimersByTime(2000);
      });
      expect(screen.queryByRole("status")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows a rebuild in progress until the next activity", () => {
    const { rerender } = render(<PreviewActivity activity={{ state: "rebuilding", at: 1 }} />);
    expect(screen.getByRole("status").textContent).toContain("Rebuilding");
    rerender(
      <PreviewActivity
        activity={{ state: "failed", message: "error: cannot find 'Foo' in scope", at: 2 }}
      />,
    );
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain("cannot find 'Foo' in scope");
  });

  it("keeps a failure up until it's dismissed, and shows the next one", () => {
    const { rerender } = render(
      <PreviewActivity activity={{ state: "failed", message: "TypeError: x", at: 1 }} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByRole("alert")).toBeNull();
    rerender(<PreviewActivity activity={{ state: "failed", message: "TypeError: y", at: 2 }} />);
    expect(screen.getByRole("alert").textContent).toContain("TypeError: y");
  });

  it("shows in the live pane from the preview's status", () => {
    show(
      preview({
        phase: "live",
        status: { ...LIVE_STATUS, activity: { state: "rebuilding", at: 5 } },
        pages: PAGES,
      }),
    );
    expect(screen.getByRole("status").textContent).toContain("Rebuilding");
  });
});
