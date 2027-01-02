import path from "node:path";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";

/** The slice of a Playwright CDPSession the capture uses; tests pass a fake. */
export interface CdpLike {
  send(method: string, params?: Record<string, unknown>): Promise<unknown>;
  on(event: string, fn: (payload: never) => void): unknown;
  off(event: string, fn: (payload: never) => void): unknown;
  detach(): Promise<void>;
}

/** Who drives the page: the agent, or the user after Take over. */
export type CaptureOwner = "agent" | "human";

export interface CaptureFrame {
  /** Base64 JPEG. */
  data: string;
  /** Wall-clock ms (Date.now scale) the frame was painted. */
  t: number;
  /** CSS viewport size the frame shows. */
  width: number;
  height: number;
}

interface ScreencastFramePayload {
  data: string;
  sessionId: number;
  metadata: { timestamp?: number; deviceWidth: number; deviceHeight: number };
}

export interface CaptureOptions {
  maxWidth?: number;
  maxHeight?: number;
  quality?: number;
  now?: () => number;
}

/**
 * One CDP screencast per page. Chrome sends a frame on every paint and stops
 * until each is acked; consumers (a recording, the live view) subscribe and the
 * screencast runs only while at least one is listening.
 */
export class PageCapture {
  owner: CaptureOwner = "agent";
  latest: CaptureFrame | undefined;
  private readonly listeners = new Set<(f: CaptureFrame) => void>();
  private running: Promise<void> | undefined;
  private closed = false;
  private readonly now: () => number;

  constructor(
    private readonly cdp: CdpLike,
    private readonly opts: CaptureOptions = {},
  ) {
    this.now = opts.now ?? Date.now;
    this.cdp.on("Page.screencastFrame", this.onFrame as (p: never) => void);
  }

  get active(): boolean {
    return this.running !== undefined;
  }

  get listenerCount(): number {
    return this.listeners.size;
  }

  /** Receive frames until the returned function is called. */
  subscribe(fn: (f: CaptureFrame) => void): () => void {
    this.listeners.add(fn);
    void this.ensureRunning().catch(() => {});
    return () => {
      if (!this.listeners.delete(fn)) return;
      if (this.listeners.size === 0) void this.stopScreencast();
    };
  }

  /** Any CDP command on this tab's session (Emulation.*, Input.*). */
  async send(method: string, params?: Record<string, unknown>): Promise<unknown> {
    if (this.closed) throw new Error("The page is closed.");
    return this.cdp.send(method, params);
  }

  /** Mouse and key input from the user's take-over, sent as real input events. */
  async input(
    method: "Input.dispatchMouseEvent" | "Input.dispatchKeyEvent" | "Input.insertText",
    params: Record<string, unknown>,
  ): Promise<void> {
    await this.send(method, params);
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.listeners.clear();
    this.cdp.off("Page.screencastFrame", this.onFrame as (p: never) => void);
    this.running = undefined;
    await this.cdp.detach().catch(() => {});
  }

  async ready(): Promise<void> {
    await this.running;
    if (!this.running || this.closed) throw new Error("The screencast is not running.");
  }

  private ensureRunning(): Promise<void> {
    if (this.closed) return Promise.resolve();
    if (this.running) return this.running;
    const start = this.cdp
      .send("Page.startScreencast", {
        format: "jpeg",
        quality: this.opts.quality ?? 70,
        maxWidth: this.opts.maxWidth ?? 1600,
        maxHeight: this.opts.maxHeight ?? 1600,
        everyNthFrame: 1,
      })
      .then(() => undefined)
      .catch((error: unknown) => {
        if (this.running === start) this.running = undefined;
        throw error;
      });
    this.running = start;
    return start;
  }

  private async stopScreencast(): Promise<void> {
    const was = this.running;
    this.running = undefined;
    if (!was || this.closed) return;
    await was.catch(() => {});
    if (this.running || this.closed) return;
    await this.cdp.send("Page.stopScreencast").catch(() => {});
  }

  private readonly onFrame = (f: ScreencastFramePayload): void => {
    // Ack first: an unacked frame stalls the screencast for every consumer.
    void this.cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
    const frame: CaptureFrame = {
      data: f.data,
      t: f.metadata.timestamp ? Math.round(f.metadata.timestamp * 1000) : this.now(),
      width: Math.round(f.metadata.deviceWidth),
      height: Math.round(f.metadata.deviceHeight),
    };
    this.latest = frame;
    for (const fn of this.listeners) {
      try {
        fn(frame);
      } catch {
        // One bad consumer must not starve the others.
      }
    }
  };
}

/** Something the compositor draws over the frames: our own clicks and the agent's notes. */
export type ReelEvent =
  { t: number; kind: "click"; x: number; y: number } | { t: number; kind: "note"; text: string };

export interface RecordedFrame {
  file: string;
  t: number;
  width: number;
  height: number;
}

// About 10 minutes at a typical paint rate; past it the recording keeps only its tail end.
export const MAX_RECORDED_FRAMES = 6000;

/**
 * Frames and events of one recording, written to disk as they arrive so a long
 * flow never sits in memory. Follows the active tab: `follow()` moves it to a
 * new page's capture.
 */
export class Recording {
  readonly frames: RecordedFrame[] = [];
  readonly events: ReelEvent[] = [];
  readonly startedAt: number;
  stoppedAt: number | undefined;
  /** Shown as the reel's opening slide. */
  intro: { title: string; lines?: string[] } | undefined;
  private unsubscribe: (() => void) | undefined;
  private writes: Promise<unknown> = Promise.resolve();
  private seq = 0;
  private capture: PageCapture | undefined;

  private constructor(
    readonly dir: string,
    private readonly now: () => number = Date.now,
  ) {
    this.startedAt = now();
  }

  get following(): PageCapture | undefined {
    return this.capture;
  }

  static async create(parent: string, now = Date.now): Promise<Recording> {
    await mkdir(parent, { recursive: true });
    return new Recording(await mkdtemp(path.join(parent, "rec-")), now);
  }

  async dispose(): Promise<void> {
    await this.stop();
    await rm(this.dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
  }

  follow(capture: PageCapture): void {
    if (this.stoppedAt !== undefined || capture === this.capture) return;
    this.unsubscribe?.();
    this.capture = capture;
    // The current picture first: a static page paints nothing until it changes.
    if (capture.latest) this.add({ ...capture.latest, t: Math.max(capture.latest.t, this.now()) });
    this.unsubscribe = capture.subscribe((f) => this.add(f));
  }

  note(text: string): void {
    this.events.push({ t: this.now(), kind: "note", text });
  }

  click(x: number, y: number): void {
    this.events.push({ t: this.now(), kind: "click", x, y });
  }

  /** Stop listening and wait for every frame to reach disk. */
  async stop(): Promise<void> {
    if (this.stoppedAt === undefined) this.stoppedAt = this.now();
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    await this.writes;
  }

  private add(f: CaptureFrame): void {
    if (this.stoppedAt !== undefined) return;
    const file = path.join(this.dir, `f-${String(++this.seq).padStart(6, "0")}.jpg`);
    this.frames.push({ file, t: f.t, width: f.width, height: f.height });
    const expired = this.frames.length > MAX_RECORDED_FRAMES ? this.frames.shift() : undefined;
    const data = Buffer.from(f.data, "base64");
    this.writes = this.writes
      .then(async () => {
        // Retire only after the queued write of that same frame has settled.
        if (expired) await rm(expired.file, { force: true }).catch(() => {});
        await writeFile(file, data);
      })
      .catch(() => {});
  }
}
