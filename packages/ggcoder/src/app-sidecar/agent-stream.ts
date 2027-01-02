// The live view of the agent's browser or device: frames to whoever watches (the
// app over SSE, a phone over WebSocket) and the user's take-over input back.
import type { AgentStreamFrame, AgentStreamInput, AgentStreamOwner } from "@kenkaiiii/gg-protocol";
import { imageSize } from "@kenkaiiii/gg-engine/internal/tools/device.js";

export interface StreamPage {
  url(): string;
  title(): Promise<string>;
  isClosed(): boolean;
}

export interface StreamCapture {
  owner: AgentStreamOwner;
  subscribe(
    fn: (f: { data: string; t: number; width: number; height: number }) => void,
  ): () => void;
  input(
    method: "Input.dispatchMouseEvent" | "Input.dispatchKeyEvent" | "Input.insertText",
    params: Record<string, unknown>,
  ): Promise<void>;
}

/** The agent's browser (a BrowserManager). */
export interface StreamBrowser {
  readonly activePage: StreamPage | undefined;
  acquire?(): () => void;
  capture(p: StreamPage): Promise<StreamCapture>;
}

/** The device tool's open target, if any. */
export interface StreamDevice {
  readonly session:
    | {
        canInput: boolean;
        screenshot(): Promise<Buffer>;
        tap(x: number, y: number): Promise<void>;
        type(text: string): Promise<void>;
      }
    | undefined;
}

export interface AgentStreamOptions {
  browser: () => StreamBrowser | undefined;
  device?: () => StreamDevice | undefined;
  /** Most frames per second sent to watchers. */
  fps?: number;
  /** How often to look for a new tab or device. */
  followMs?: number;
  devicePollMs?: number;
}

const BUTTONS = new Set(["left", "right", "middle"]);

export class AgentStream {
  private readonly watchers = new Set<(f: AgentStreamFrame) => void>();
  private timer: NodeJS.Timeout | undefined;
  private following: { page: StreamPage; capture: StreamCapture; off: () => void } | undefined;
  private viewing?: { page: StreamPage; release?: () => void };
  private deviceTimer: NodeJS.Timeout | undefined;
  private deviceOwner: AgentStreamOwner = "agent";
  private deviceSize = { width: 0, height: 0 };
  private idleSent = false;
  private lastSent = 0;
  private queued: AgentStreamFrame | undefined;
  private flushTimer: NodeJS.Timeout | undefined;
  private meta = { url: "", title: "" };

  constructor(private readonly opts: AgentStreamOptions) {}

  get owner(): AgentStreamOwner {
    return this.following ? this.following.capture.owner : this.deviceOwner;
  }

  get source(): "browser" | "device" | null {
    if (this.following) return "browser";
    return this.opts.device?.()?.session ? "device" : null;
  }

  get watching(): number {
    return this.watchers.size;
  }

  watch(fn: (f: AgentStreamFrame) => void): () => void {
    this.watchers.add(fn);
    if (this.watchers.size === 1) this.start();
    else void this.tick();
    return () => {
      if (!this.watchers.delete(fn)) return;
      if (this.watchers.size === 0) this.stop();
    };
  }

  /** Take over, give back, or send the user's input to the page or device. */
  async input(msg: AgentStreamInput): Promise<void> {
    await this.tick();
    const cap = this.following?.capture;
    if (msg.type === "take" || msg.type === "give") {
      const owner: AgentStreamOwner = msg.type === "take" ? "human" : "agent";
      if (cap) cap.owner = owner;
      else this.deviceOwner = owner;
      this.emit({ type: "owner", owner }, true);
      return;
    }
    if (this.owner !== "human") throw new Error("Take over first.");
    if (cap) {
      if (msg.type === "mouse") {
        const button = msg.button && BUTTONS.has(msg.button) ? msg.button : "left";
        const type =
          msg.action === "move"
            ? "mouseMoved"
            : msg.action === "down"
              ? "mousePressed"
              : msg.action === "up"
                ? "mouseReleased"
                : "mouseWheel";
        await cap.input("Input.dispatchMouseEvent", {
          type,
          x: msg.x,
          y: msg.y,
          ...(type === "mousePressed" || type === "mouseReleased"
            ? { button, clickCount: msg.clickCount ?? 1 }
            : {}),
          ...(type === "mouseWheel" ? { deltaX: msg.deltaX ?? 0, deltaY: msg.deltaY ?? 0 } : {}),
        });
        return;
      }
      if (msg.type === "key") {
        const printable = msg.action === "down" && msg.text && msg.text.length === 1;
        await cap.input("Input.dispatchKeyEvent", {
          type: msg.action === "up" ? "keyUp" : printable ? "keyDown" : "rawKeyDown",
          key: msg.key,
          ...(msg.code ? { code: msg.code } : {}),
          ...(printable ? { text: msg.text } : {}),
        });
        return;
      }
      await cap.input("Input.insertText", { text: msg.text });
      return;
    }
    const dev = this.opts.device?.()?.session;
    if (!dev) throw new Error("Nothing to control: the agent has no browser or device open.");
    if (!dev.canInput) throw new Error("This device can't take input here.");
    const { width, height } = this.deviceSize;
    if (msg.type === "mouse" && msg.action === "up" && width && height)
      await dev.tap(
        Math.min(1, Math.max(0, msg.x / width)),
        Math.min(1, Math.max(0, msg.y / height)),
      );
    else if (msg.type === "text") await dev.type(msg.text);
    else if (msg.type === "key" && msg.action === "down" && msg.text) await dev.type(msg.text);
  }

  private start(): void {
    this.idleSent = false;
    void this.tick();
    this.timer = setInterval(() => void this.tick(), this.opts.followMs ?? 700);
    this.timer.unref?.();
  }

  private stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
    clearTimeout(this.flushTimer);
    this.flushTimer = undefined;
    this.queued = undefined;
    this.stopDevice();
    this.viewing?.release?.();
    this.viewing = undefined;
    // Nobody can drive what nobody sees: hand control back.
    if (this.following) {
      this.following.capture.owner = "agent";
      this.following.off();
      this.following = undefined;
    }
    this.deviceOwner = "agent";
  }

  /** Follow the active tab, else the device, else say there's nothing to show. */
  async tick(): Promise<void> {
    if (this.watchers.size === 0) return;
    const browser = this.opts.browser();
    const page = browser?.activePage;
    if (this.viewing && (this.viewing.page !== page || page?.isClosed())) {
      this.viewing.release?.();
      this.viewing = undefined;
    }
    if (browser && page && !page.isClosed()) {
      this.stopDevice();
      this.viewing ??= { page, release: browser.acquire?.() };
      const viewing = this.viewing;
      if (this.following?.page !== page) {
        const capture = await browser.capture(page).catch(() => undefined);
        if (
          !capture ||
          this.viewing !== viewing ||
          this.following?.page === page ||
          page.isClosed()
        )
          return;
        const owner = this.following?.capture.owner ?? "agent";
        if (this.following) {
          this.following.capture.owner = "agent";
          this.following.off();
        }
        capture.owner = owner;
        const off = capture.subscribe((f) =>
          this.emit({
            type: "frame",
            source: "browser",
            ...f,
            owner: capture.owner,
            url: this.meta.url,
            title: this.meta.title,
          }),
        );
        this.following = { page, capture, off };
        this.idleSent = false;
      }
      const title = await page.title().catch(() => this.meta.title);
      if (this.viewing === viewing) this.meta = { url: page.url(), title };
      return;
    }
    if (this.following) {
      this.following.capture.owner = "agent";
      this.following.off();
      this.following = undefined;
    }
    const dev = this.opts.device?.()?.session;
    if (dev) {
      if (!this.deviceTimer) this.startDevice();
      return;
    }
    this.stopDevice();
    if (!this.idleSent) {
      this.idleSent = true;
      this.emit({ type: "idle" }, true);
    }
  }

  private startDevice(): void {
    this.idleSent = false;
    let busy = false;
    const grab = async (): Promise<void> => {
      const dev = this.opts.device?.()?.session;
      if (busy || !dev) return;
      busy = true;
      try {
        const data = await dev.screenshot();
        const size = imageSize(data);
        if (size) this.deviceSize = size;
        this.emit({
          type: "frame",
          source: "device",
          data: data.toString("base64"),
          width: this.deviceSize.width,
          height: this.deviceSize.height,
          t: Date.now(),
          owner: this.deviceOwner,
        });
      } catch {
        // A screenshot can fail mid-boot; the next poll tries again.
      } finally {
        busy = false;
      }
    };
    void grab();
    this.deviceTimer = setInterval(() => void grab(), this.opts.devicePollMs ?? 500);
    this.deviceTimer.unref?.();
  }

  private stopDevice(): void {
    clearInterval(this.deviceTimer);
    this.deviceTimer = undefined;
  }

  /** Frames go out at most `fps` a second, newest wins; control messages go at once. */
  private emit(f: AgentStreamFrame, now = false): void {
    if (now || f.type !== "frame") {
      for (const fn of this.watchers) fn(f);
      return;
    }
    const gap = 1000 / (this.opts.fps ?? 6);
    const wait = this.lastSent + gap - Date.now();
    if (wait <= 0 && !this.flushTimer) {
      this.lastSent = Date.now();
      for (const fn of this.watchers) fn(f);
      return;
    }
    this.queued = f;
    this.flushTimer ??= setTimeout(
      () => {
        this.flushTimer = undefined;
        const q = this.queued;
        this.queued = undefined;
        if (!q) return;
        this.lastSent = Date.now();
        for (const fn of this.watchers) fn(q);
      },
      Math.max(0, wait),
    );
  }
}
