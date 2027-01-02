import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import type { Browser, BrowserContext, Page, Request, Response } from "playwright";
import { log } from "@kenkaiiii/gg-core";
import { PageCapture, type CaptureOwner, type CdpLike, Recording } from "./browser-capture.js";

export const BROWSER_INSTALL_HINT =
  "No browser available. Install Google Chrome, or add the optional dependency and download Chromium:\n" +
  "  pnpm add -w playwright && npx playwright install chromium\n" +
  "Then run the script again.";

/** Thrown when neither Playwright's Chromium nor an installed Chrome can start. */
export class BrowserUnavailableError extends Error {}

export const SLOW_REQUEST_MS = 1000;

// Per document: a random id and a count of DOM changes and input events, so an
// action can reuse the page tree taken after the previous one when nothing changed.
const CHANGE_COUNTER = `(() => {
  let n = 0;
  const id = Math.random().toString(36).slice(2);
  const bump = () => { n++; };
  Object.defineProperty(globalThis, "__ggChanges", { get: () => id + ":" + n, configurable: true });
  new MutationObserver(bump).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
  addEventListener("input", bump, true);
  addEventListener("change", bump, true);
})()`;
// An idle Chromium holds hundreds of MB in a long-lived app session.
export const IDLE_CLOSE_MS = 10 * 60_000;
export const IDLE_PAUSE_MS = 60_000;
export const DIAGNOSTIC_LIMIT = 200;

// Freeze only running, infinite CSS loops on local previews, never the page's JS clock.
const PAUSE_LOOPS = `(() => {
  if (!['localhost', '127.0.0.1', '[::1]'].includes(location.hostname) ||
      document.readyState !== 'complete' || document.querySelector('form,input,video,audio,iframe')) return;
  const loops = document.getAnimations().filter(a => a instanceof CSSAnimation &&
    a.playState === 'running' && a.effect?.getTiming().iterations === Infinity);
  if (!loops.length) return;
  for (const a of loops) a.pause();
  return () => { for (const a of loops) if (a.playState === 'paused') a.play(); };
})()`;

type ResumeLoops = () => Promise<void>;

async function pauseLoops(capture: PageCapture): Promise<ResumeLoops | undefined> {
  if (capture.owner === "human" || capture.listenerCount) return;
  const { result } = (await capture.send("Runtime.evaluate", { expression: PAUSE_LOOPS })) as {
    result: { objectId?: string };
  };
  const objectId = result.objectId;
  if (!objectId) return;
  return async () => {
    // Navigation discards the old document's handle, not the next document's animations.
    await capture
      .send("Runtime.callFunctionOn", { objectId, functionDeclaration: "function() { this(); }" })
      .catch(() => {});
    await capture.send("Runtime.releaseObject", { objectId }).catch(() => {});
  };
}

function retain<T>(list: T[], entry: T): void {
  if (list.length >= DIAGNOSTIC_LIMIT) list.shift();
  list.push(entry);
}

export interface ConsoleEntry {
  id: number;
  level: string;
  text: string;
  where?: string;
  stack?: string;
}

export interface NetworkEntry {
  id: number;
  method: string;
  url: string;
  type: string;
  status: number;
  failure?: string;
  ms: number | null;
  request: Request;
  response?: Response;
}

export interface CaptureMark {
  console: number;
  network: number;
  events: number;
}

export interface Chromium {
  launch(opts: { headless: boolean; channel?: string }): Promise<Browser>;
}

// Longest one browser call waits on the download; it keeps going after that.
export const INSTALL_WAIT_MS = 100_000;
const INSTALL_TIMEOUT_MS = 15 * 60_000;

let chromiumModule: Promise<Chromium> | undefined;
function loadChromium(): Promise<Chromium> {
  chromiumModule ??= (async () => {
    // Non-literal specifier: playwright is optional and externalized by the sidecar bundle.
    const name: string = "playwright";
    const mod = (await import(name)) as { chromium?: Chromium };
    if (!mod.chromium) throw new Error("playwright.chromium unavailable");
    return mod.chromium;
  })();
  chromiumModule.catch(() => (chromiumModule = undefined));
  return chromiumModule;
}

let installing: Promise<void> | undefined;
// Each Playwright release pins one Chromium build, so an upgrade orphans the old download.
function installChromium(): Promise<void> {
  installing ??= new Promise<void>((resolve, reject) => {
    let cli: string;
    try {
      const require = createRequire(import.meta.url);
      cli = path.join(path.dirname(require.resolve("playwright/package.json")), "cli.js");
    } catch (err) {
      reject(err instanceof Error ? err : new Error(String(err)));
      return;
    }
    log("INFO", "browser", "Downloading Chromium", { cli });
    // --no-remove: other projects may still use older browser builds.
    const child = spawn(
      process.execPath,
      [cli, "install", "--no-remove", "--no-progress", "chromium-headless-shell"],
      { stdio: ["ignore", "pipe", "pipe"], windowsHide: true },
    );
    let output = "";
    const keep = (d: Buffer): void => {
      output = (output + d.toString()).slice(-2000);
    };
    child.stdout.on("data", keep);
    child.stderr.on("data", keep);
    const timer = setTimeout(() => child.kill(), INSTALL_TIMEOUT_MS);
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) {
        log("INFO", "browser", "Chromium downloaded");
        resolve();
        return;
      }
      const tail = output.trim().split("\n").slice(-5).join("\n");
      log("WARN", "browser", "Chromium download failed", { code, tail });
      reject(new Error(tail || `playwright install exited with ${code}`));
    });
  });
  installing.catch(() => (installing = undefined));
  return installing;
}

export interface BrowserManagerOptions {
  loadChromium?: () => Promise<Chromium>;
  installChromium?: () => Promise<void>;
  installWaitMs?: number;
  idlePauseMs?: number;
}

const isModuleNotFound = (err: unknown): boolean => {
  const code = (err as NodeJS.ErrnoException | undefined)?.code;
  return code === "ERR_MODULE_NOT_FOUND" || code === "MODULE_NOT_FOUND";
};
const isBinaryMissing = (err: unknown): boolean =>
  /executable doesn't exist|playwright install|chromium distribution .* is not found/i.test(
    err instanceof Error ? err.message : String(err),
  );

export const shortUrl = (u: string): string => {
  try {
    const x = new URL(u);
    return x.pathname + x.search;
  } catch {
    return u;
  }
};

/**
 * One browser per session that stays open between `browser` calls, so a flow
 * (sign in, then test) spans several scripts. Records console messages, page
 * errors and requests so every call can report what went wrong.
 */
export class BrowserManager {
  console: ConsoleEntry[] = [];
  network: NetworkEntry[] = [];
  events: string[] = [];
  readonly pending = new Map<Request, number>();
  private pendingCount = 0;
  get omittedPending(): number {
    return this.pendingCount - this.pending.size;
  }
  reported: CaptureMark = { console: 0, network: 0, events: 0 };
  /** The latest page tree per tab and the change count it was taken at. */
  readonly lastSnapshot = new WeakMap<Page, { snap: string; at: string }>();

  /** The recording in progress; it spans calls until `stop()`. */
  recording: Recording | undefined;
  /** Screenshots kept by name (`screenshot({as})`) for `compare()`. */
  readonly namedShots = new Map<string, { path: string; data: Buffer }>();
  /** Hash of the last screenshot per tab, for `if_changed`. */
  readonly lastShotHash = new WeakMap<Page, string>();
  /** Emulated prefers-color-scheme, applied to every tab. */
  scheme: "light" | "dark" | undefined;

  private browser: Browser | undefined;
  private context: BrowserContext | undefined;
  private readonly captures = new Map<Page, Promise<PageCapture>>();
  private readonly captureListeners = new Set<(page: Page, capture: PageCapture) => void>();
  private current: Page | undefined;
  private launching: Promise<Page> | undefined;
  private idleTimer: NodeJS.Timeout | undefined;
  private closedWhileIdle = false;
  private pauseTimer: NodeJS.Timeout | undefined;
  private users = 0;
  private paused?: Promise<(ResumeLoops | undefined)[]>;
  private waking = Promise.resolve();
  private generation = 0;
  private counts: CaptureMark = { console: 0, network: 0, events: 0 };
  private starting?: Promise<Recording>;
  private disarm?: () => void;
  private cleanup = Promise.resolve();

  constructor(private readonly opts: BrowserManagerOptions = {}) {}

  get isOpen(): boolean {
    return this.context !== undefined;
  }

  /** The active tab, launching the browser on first use. */
  async page(): Promise<Page> {
    const p = await this.resolvePage();
    await this.wake();
    this.touch();
    // A recording follows the active tab, popups included.
    if (this.recording) this.recording.follow(await this.capture(p));
    return p;
  }

  private async resolvePage(): Promise<Page> {
    if (this.current && !this.current.isClosed()) return this.current;
    if (this.context) {
      const open = this.context.pages().filter((p) => !p.isClosed());
      this.current = open.at(-1) ?? (await this.context.newPage());
      return this.current;
    }
    this.launching ??= this.launch().finally(() => (this.launching = undefined));
    return this.launching;
  }

  /** The active tab without launching, for the live view. */
  get activePage(): Page | undefined {
    return this.current && !this.current.isClosed() ? this.current : undefined;
  }

  /** The tab's CDP screencast and input channel, created on first use. */
  async capture(p: Page): Promise<PageCapture> {
    await this.wake();
    return this.captureFor(p);
  }

  private captureFor(p: Page): Promise<PageCapture> {
    let cap = this.captures.get(p);
    if (cap) return cap;
    const context = this.context;
    if (!context) return Promise.reject(new Error("The browser is not open."));
    cap = context.newCDPSession(p).then(async (session) => {
      const c = new PageCapture(session as unknown as CdpLike);
      try {
        if (this.scheme) await this.applyScheme(c, this.scheme);
        for (const fn of this.captureListeners) fn(p, c);
        return c;
      } catch (error) {
        await c.close();
        throw error;
      }
    });
    this.captures.set(p, cap);
    p.once("close", () => {
      void cap.then((c) => c.close()).catch(() => {});
      this.captures.delete(p);
    });
    cap.catch(() => this.captures.delete(p));
    return cap;
  }

  /** Called with each tab capture as it's created (the live view attaches here). */
  onCapture(fn: (page: Page, capture: PageCapture) => void): () => void {
    this.captureListeners.add(fn);
    return () => this.captureListeners.delete(fn);
  }

  /** Who drives the active tab: the agent, or the user after Take over. */
  async owner(): Promise<CaptureOwner> {
    const p = this.activePage;
    const cap = p ? this.captures.get(p) : undefined;
    return cap ? ((await cap.catch(() => undefined))?.owner ?? "agent") : "agent";
  }

  /** Emulate a colour scheme on every tab; undefined goes back to the page's own. */
  async setScheme(scheme: "light" | "dark" | undefined): Promise<void> {
    this.scheme = scheme;
    const active = this.activePage;
    // A new capture applies the scheme itself.
    if (active && !this.captures.has(active)) await this.capture(active).catch(() => {});
    for (const cap of this.captures.values()) {
      const c = await cap.catch(() => undefined);
      if (c) await this.applyScheme(c, scheme);
    }
  }

  private applyScheme(c: PageCapture, scheme: "light" | "dark" | undefined): Promise<void> {
    return c
      .send("Emulation.setEmulatedMedia", {
        features: [{ name: "prefers-color-scheme", value: scheme ?? "" }],
      })
      .then(() => undefined);
  }

  /** A page in its own context, for drawing reels and grids out of the agent's sight. */
  async scratchPage(width: number, height: number): Promise<Page> {
    if (!this.browser) await this.page();
    const browser = this.browser;
    if (!browser) throw new Error("The browser is not open.");
    const ctx = await browser.newContext({ viewport: { width, height } });
    try {
      const page = await ctx.newPage();
      page.once("close", () => void ctx.close().catch(() => {}));
      return page;
    } catch (error) {
      await ctx.close().catch(() => {});
      throw error;
    }
  }

  acquire(): () => void {
    this.users++;
    clearTimeout(this.idleTimer);
    clearTimeout(this.pauseTimer);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      if (--this.users === 0) this.touch();
    };
  }

  private schedulePause(): void {
    clearTimeout(this.pauseTimer);
    if (!this.context || this.users || this.pendingCount || this.recording || this.paused) return;
    this.pauseTimer = setTimeout(() => {
      if (!this.context || this.users || this.pendingCount || this.recording) return;
      const local = this.context
        .pages()
        .filter(
          (p) => !p.isClosed() && /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(p.url()),
        );
      this.paused = Promise.all(
        local.map((p) =>
          this.captureFor(p)
            .then(pauseLoops)
            .catch(() => undefined),
        ),
      );
    }, this.opts.idlePauseMs ?? IDLE_PAUSE_MS);
    this.pauseTimer.unref();
  }

  private wake(): Promise<void> {
    if (this.paused) {
      const paused = this.paused;
      this.paused = undefined;
      this.waking = this.waking.then(async () => {
        await Promise.all((await paused).map((resume) => resume?.()));
      });
    }
    return this.waking;
  }

  touch(): void {
    clearTimeout(this.idleTimer);
    if (!this.context || this.users) return;
    this.schedulePause();
    this.idleTimer = setTimeout(() => void this.closeIfIdle(), IDLE_CLOSE_MS);
    this.idleTimer.unref();
  }

  private async closeIfIdle(): Promise<void> {
    const timer = this.idleTimer;
    const captures = await Promise.allSettled(this.captures.values());
    if (timer !== this.idleTimer || !this.context || this.users) return;
    if (
      this.recording ||
      this.starting ||
      captures.some(
        (c) => c.status === "fulfilled" && (c.value.owner === "human" || c.value.listenerCount),
      )
    ) {
      this.touch();
      return;
    }
    this.closedWhileIdle = true;
    await this.shutdown();
  }

  startRecording(parent: string, signal: AbortSignal): Promise<Recording> {
    if (this.starting || this.recording) throw new Error("Already recording.");
    this.starting = this.prepareRecording(parent, signal).finally(() => {
      this.starting = undefined;
    });
    return this.starting;
  }

  private async prepareRecording(parent: string, signal: AbortSignal): Promise<Recording> {
    const page = await this.page();
    const capture = await this.capture(page);
    const rec = await Recording.create(parent);
    try {
      rec.follow(capture);
      await capture.ready();
      signal.throwIfAborted();
      if (page.isClosed() || !this.captures.has(page)) throw new Error("The page is closed.");
      const cancel = () => {
        if (this.recording === rec) void this.cancelRecording();
      };
      signal.addEventListener("abort", cancel, { once: true });
      this.disarm = () => signal.removeEventListener("abort", cancel);
      this.recording = rec;
      return rec;
    } catch (error) {
      await rec.dispose();
      throw error;
    }
  }

  takeRecording(): Recording | undefined {
    const rec = this.recording;
    this.disarm?.();
    this.disarm = undefined;
    this.recording = undefined;
    return rec;
  }

  async cancelRecording(): Promise<void> {
    if (this.starting) await this.starting.catch(() => {});
    const rec = this.takeRecording();
    if (rec) this.cleanup = this.cleanup.then(() => rec.dispose());
    await this.cleanup;
  }

  async shutdown(): Promise<void> {
    const browser = this.browser;
    const cleanup = this.reset();
    await Promise.all([cleanup, browser?.close().catch(() => {}), this.launching?.catch(() => {})]);
  }

  mark(): CaptureMark {
    return { ...this.counts };
  }

  get evicted(): CaptureMark {
    return {
      console: this.counts.console - this.console.length,
      network: this.counts.network - this.network.length,
      events: this.counts.events - this.events.length,
    };
  }

  private event(message: string): void {
    this.counts.events++;
    retain(this.events, message);
  }

  /** Problems and events since `from`, so bugs surface without asking for them. */
  newSince(from: CaptureMark): { problems: string[]; events: string[] } {
    const problems: string[] = [];
    const dropped = this.evicted;
    const events = this.events.slice(Math.max(0, from.events - dropped.events));
    for (const key of ["console", "network", "events"] as const) {
      if (from[key] < dropped[key])
        events.unshift(`${dropped[key] - from[key]} earlier ${key} entries evicted.`);
    }
    for (const c of this.console.slice(Math.max(0, from.console - dropped.console)))
      if (c.level === "error" || c.level === "pageerror")
        problems.push(`console ${c.level}: ${c.text}`);
    for (const n of this.network.slice(Math.max(0, from.network - dropped.network))) {
      if (n.status >= 400 || n.failure)
        problems.push(`network ${n.method} ${shortUrl(n.url)} → ${n.failure ?? n.status}`);
      else if (n.ms !== null && n.ms > SLOW_REQUEST_MS)
        problems.push(`slow ${n.method} ${shortUrl(n.url)} ${n.ms} ms`);
    }
    return { problems, events };
  }

  private reset(): Promise<void> {
    this.generation++;
    clearTimeout(this.idleTimer);
    clearTimeout(this.pauseTimer);
    this.paused = undefined;
    this.waking = Promise.resolve();
    this.captures.clear();
    this.namedShots.clear();
    this.scheme = undefined;
    this.browser = undefined;
    this.context = undefined;
    this.current = undefined;
    this.console = [];
    this.network = [];
    this.events = [];
    this.pending.clear();
    this.pendingCount = 0;
    this.counts = { console: 0, network: 0, events: 0 };
    this.reported = this.mark();
    return this.cancelRecording();
  }

  private async launch(): Promise<Page> {
    const generation = this.generation;
    let chromium: Chromium;
    try {
      chromium = await (this.opts.loadChromium ?? loadChromium)();
    } catch (err) {
      if (isModuleNotFound(err)) throw new BrowserUnavailableError(BROWSER_INSTALL_HINT);
      const reason = err instanceof Error ? err.message : String(err);
      throw new BrowserUnavailableError(`${BROWSER_INSTALL_HINT}\n(load error: ${reason})`);
    }
    let browser: Browser | undefined;
    let downloaded = false;
    try {
      browser = await chromium.launch({ headless: true });
    } catch (err) {
      if (!isBinaryMissing(err)) throw err;
      // Playwright's own Chromium isn't downloaded; an installed Chrome works as well.
      browser = await chromium.launch({ headless: true, channel: "chrome" }).catch(() => undefined);
    }
    if (!browser) {
      await this.download();
      downloaded = true;
      browser = await chromium.launch({ headless: true }).catch((err: unknown): never => {
        const reason = err instanceof Error ? err.message : String(err);
        throw new BrowserUnavailableError(`${BROWSER_INSTALL_HINT}\n(launch error: ${reason})`);
      });
    }
    try {
      if (generation !== this.generation) throw new Error("The browser was closed.");
      const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      await context.addInitScript({ content: CHANGE_COUNTER });
      context.on("page", (p) => this.attach(p));
      const page = await context.newPage();
      if (generation !== this.generation) throw new Error("The browser was closed.");
      browser.on("disconnected", () => {
        if (this.browser === browser) void this.reset();
      });
      this.browser = browser;
      this.context = context;
      this.current = page;
      if (downloaded) this.event("Downloaded Chromium for the browser tool (one-time setup).");
      if (this.closedWhileIdle) {
        this.closedWhileIdle = false;
        this.event(
          `The browser was closed after ${IDLE_CLOSE_MS / 60_000} idle minutes; this is a fresh one (logins and cookies were reset).`,
        );
      }
      return page;
    } catch (error) {
      await browser.close().catch(() => {});
      throw error;
    }
  }

  private async download(): Promise<void> {
    const install = (this.opts.installChromium ?? installChromium)();
    let timer: NodeJS.Timeout | undefined;
    const stillRunning = new Promise<"waiting">((r) => {
      timer = setTimeout(() => r("waiting"), this.opts.installWaitMs ?? INSTALL_WAIT_MS);
    });
    try {
      const done = await Promise.race([install.then(() => "done" as const), stillRunning]);
      if (done === "waiting")
        throw new BrowserUnavailableError(
          "Chromium for the browser tool is still downloading (one-time, about 100 MB). " +
            "Call browser again in a minute; do not look for another browser.",
        );
    } catch (err) {
      if (err instanceof BrowserUnavailableError) throw err;
      const reason = err instanceof Error ? err.message : String(err);
      throw new BrowserUnavailableError(
        `Could not download Chromium automatically: ${reason}\n${BROWSER_INSTALL_HINT}`,
      );
    } finally {
      clearTimeout(timer);
    }
  }

  private attach(p: Page): void {
    p.on("console", (m) => {
      const loc = m.location();
      retain(this.console, {
        id: ++this.counts.console,
        level: m.type(),
        text: m.text(),
        where: loc?.url ? `${shortUrl(loc.url)}:${(loc.lineNumber ?? 0) + 1}` : undefined,
      });
    });
    p.on("pageerror", (e) => {
      retain(this.console, {
        id: ++this.counts.console,
        level: "pageerror",
        text: e.message,
        stack: e.stack,
      });
    });
    // An unanswered dialog blocks the page; the click that opened it meant to go ahead.
    p.on("dialog", (d) => {
      this.event(`${d.type()} dialog "${d.message()}" was accepted`);
      void d.accept(d.type() === "prompt" ? d.defaultValue() : undefined).catch(() => {});
    });
    p.on("popup", (pop) => {
      this.current = pop;
      void pop
        .waitForLoadState("domcontentloaded")
        .catch(() => {})
        .then(() => this.event(`Switched to a new tab: ${pop.url()}`));
    });
    p.on("download", (dl) => this.event(`Download started: ${dl.suggestedFilename()} (not saved)`));
    // Only the latest requests need strong references. Unlisted requests still block idling.
    const started = new WeakMap<Request, number>();
    let pending = 0;
    const generation = this.generation;
    p.once("close", () => {
      if (generation !== this.generation) return;
      for (const request of this.pending.keys())
        if (started.has(request)) this.pending.delete(request);
      this.pendingCount -= pending;
      pending = 0;
      this.schedulePause();
    });
    p.on("request", (r) => {
      if (generation !== this.generation || p.isClosed()) return;
      clearTimeout(this.pauseTimer);
      void this.wake();
      const t = performance.now();
      started.set(r, t);
      pending++;
      this.pendingCount++;
      if (this.pending.size >= DIAGNOSTIC_LIMIT)
        this.pending.delete(this.pending.keys().next().value!);
      this.pending.set(r, t);
    });
    const done = (r: Request, status: number, failure?: string, response?: Response): void => {
      if (generation !== this.generation || p.isClosed()) return;
      const t0 = started.get(r);
      if (started.delete(r)) {
        pending--;
        this.pendingCount--;
      }
      this.pending.delete(r);
      if (!this.pendingCount) this.schedulePause();
      retain(this.network, {
        id: ++this.counts.network,
        method: r.method(),
        url: r.url(),
        type: r.resourceType(),
        status,
        failure,
        ms: t0 === undefined ? null : Math.round(performance.now() - t0),
        request: r,
        response,
      });
    };
    // Logged at response headers: Chrome skips requestfinished when a body is never read.
    p.on("response", (res) => done(res.request(), res.status(), undefined, res));
    p.on("requestfailed", (r) => done(r, 0, r.failure()?.errorText ?? "failed"));
  }
}
