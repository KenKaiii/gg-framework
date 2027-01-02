import path from "node:path";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { z } from "zod";
import type { AgentTool, StructuredToolResult, ToolContext } from "@kenkaiiii/gg-agent";
import { downscaleForPreview, shrinkToFit } from "../utils/image.js";
import { runBrowserScript } from "./browser-sandbox.js";
import { BrowserManager } from "./browser-session.js";
import type { RecordedFrame, ReelEvent } from "./browser-capture.js";
import type { Video } from "./browser-api.js";
import { REEL_FPS, renderReel, type ReelSource, type SlideTone } from "./reel.js";

/** A booted simulator or emulator, or a native desktop window. */
export interface DeviceTarget {
  id: string;
  name: string;
  kind: "ios" | "android" | "window";
  /** The app that owns a window. */
  app?: string;
}

/** An accessibility element; its box in fractions (0..1) of the screen or window. */
export interface DeviceElementInfo {
  role: string;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export type DeviceKeyName = "enter" | "backspace";

/** A native clip being recorded; `stop()` resolves to the finished H.264 mp4. */
export interface NativeRecording {
  stop(): Promise<{ path: string }>;
}

/** One open target; positions are fractions of its screen. */
export interface DeviceSession {
  target: DeviceTarget;
  canInput: boolean;
  canInspect: boolean;
  screenshot(): Promise<Buffer>;
  elements(): Promise<DeviceElementInfo[]>;
  tap(x: number, y: number): Promise<void>;
  swipe(x1: number, y1: number, x2: number, y2: number, ms: number): Promise<void>;
  type(text: string): Promise<void>;
  key(key: DeviceKeyName): Promise<void>;
  /** Record the screen natively into `file`; absent targets are recorded frame by frame. */
  startRecording?(file: string): Promise<NativeRecording | undefined>;
}

/** What the app sidecar provides: phones through simctl/idb/adb, windows through the OS. */
export interface DeviceHandler {
  list(): Promise<DeviceTarget[]>;
  open(id: string): Promise<DeviceSession>;
}

export const DEVICE_API_NAMES = [
  "devices",
  "use",
  "tree",
  "tap",
  "swipe",
  "type",
  "key",
  "screenshot",
  "record",
  "note",
  "stop",
] as const;

const DEVICE_SCRIPT_TIMEOUT_MS = 120_000;
const MAX_DEVICE_IMAGES = 4;
const MAX_DEVICE_OUTPUT = 10_000;
// Polled frames for targets without a native recorder (desktop windows).
export const FRAME_POLL_MS = Math.ceil(1000 / REEL_FPS);
const MAX_POLLED_FRAMES = 2400;
const MAX_RECORDING_MS = 120_000;

const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const num = (v: unknown): number | undefined =>
  typeof v === "number" && Number.isFinite(v) ? v : undefined;
const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);

/** Pixel size of a PNG or JPEG. */
export function imageSize(buf: Buffer): { width: number; height: number } | undefined {
  if (buf.length >= 24 && buf.readUInt32BE(0) === 0x89504e47)
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return undefined;
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) return undefined;
    const marker = buf[i + 1]!;
    const len = buf.readUInt16BE(i + 2);
    // SOF0..SOF15 except DHT (C4), JPG (C8) and DAC (CC) carry the frame size.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
      return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    i += 2 + len;
  }
  return undefined;
}

/** Find an element by its label: exact match first, then a case-insensitive substring. */
export function findElement(
  elements: DeviceElementInfo[],
  label: string,
  nth = 0,
): DeviceElementInfo | undefined {
  const want = label.trim().toLowerCase();
  const exact = elements.filter((e) => e.label.trim().toLowerCase() === want);
  const pool = exact.length ? exact : elements.filter((e) => e.label.toLowerCase().includes(want));
  return pool[nth];
}

interface DeviceRecording {
  session: DeviceSession;
  startedAt: number;
  events: ReelEvent[];
  intro?: { title: string; lines?: string[] };
  native?: { rec: NativeRecording; width: number; height: number };
  frames?: RecordedFrame[];
  dir: string;
  timer?: NodeJS.Timeout;
  disarm?: () => void;
  polling?: Promise<unknown>;
}

/** State that outlives one tool call: the chosen target, its last tree and a recording. */
export class DeviceState {
  session: DeviceSession | undefined;
  lastTree: DeviceElementInfo[] = [];
  recording: DeviceRecording | undefined;
  private compositor: BrowserManager | undefined;

  constructor(private readonly newCompositor: () => BrowserManager = () => new BrowserManager()) {}

  /** A browser for drawing reels; closed again after each render. */
  async withCompositor<T>(fn: (m: BrowserManager) => Promise<T>): Promise<T> {
    this.compositor ??= this.newCompositor();
    try {
      return await fn(this.compositor);
    } finally {
      await this.compositor.shutdown().catch(() => {});
      this.compositor = undefined;
    }
  }

  takeRecording(): DeviceRecording | undefined {
    const rec = this.recording;
    this.recording = undefined;
    rec?.disarm?.();
    clearInterval(rec?.timer);
    return rec;
  }

  private cleanup = Promise.resolve();
  private starting?: Promise<unknown>;

  startRecording(start: () => Promise<unknown>): Promise<unknown> {
    if (this.starting || this.recording) return Promise.resolve("Already recording.");
    this.starting = start().finally(() => {
      this.starting = undefined;
    });
    return this.starting;
  }

  cancelRecording(): Promise<void> {
    const rec = this.takeRecording();
    if (rec) this.cleanup = this.cleanup.then(() => discardRecording(rec));
    return this.cleanup;
  }

  async shutdown(): Promise<void> {
    await this.starting?.catch(() => {});
    await this.cancelRecording();
    await this.compositor?.shutdown().catch(() => {});
  }
}

async function discardRecording(rec: DeviceRecording): Promise<void> {
  rec.disarm?.();
  clearInterval(rec.timer);
  await rec.native?.rec.stop().catch(() => {});
  await rec.polling;
  await rm(rec.dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
}

const describeTarget = (t: DeviceTarget): string =>
  `${t.id}: ${t.name}${t.app && t.app !== t.name ? ` (${t.app})` : ""} [${t.kind === "window" ? "desktop window" : t.kind === "ios" ? "iOS Simulator" : "Android emulator"}]`;

function createDeviceApi(
  cwd: string,
  handler: DeviceHandler,
  state: DeviceState,
  shots: { path: string; data: Buffer }[],
  videos: Video[],
  signal: AbortSignal,
  runSignal = signal,
): (name: string, args: unknown[]) => Promise<unknown> {
  const outDir = path.join(cwd, ".gg", "device");

  const current = async (): Promise<DeviceSession> => {
    if (state.session) return state.session;
    const list = await handler.list();
    const phone = list.find((t) => t.kind !== "window");
    if (!phone)
      throw new Error(
        "No booted iOS Simulator or Android emulator. Boot one and start the app, or use(id) a desktop window from devices().",
      );
    state.session = await handler.open(phone.id);
    return state.session;
  };

  const needInput = (s: DeviceSession): void => {
    if (!s.canInput)
      throw new Error(
        s.target.kind === "ios"
          ? "Taps on the iOS Simulator need idb (pip install fb-idb)."
          : "This target can't take input here.",
      );
  };

  const resolvePoint = async (
    s: DeviceSession,
    target: unknown,
  ): Promise<{ x: number; y: number; what: string }> => {
    const o = obj(target);
    if (num(o.x) !== undefined && num(o.y) !== undefined) {
      const x = num(o.x)!;
      const y = num(o.y)!;
      if (x < 0 || x > 1 || y < 0 || y > 1)
        throw new Error("x and y are fractions of the screen, 0 to 1.");
      return { x, y, what: `(${x.toFixed(2)}, ${y.toFixed(2)})` };
    }
    const ref =
      typeof target === "string" && /^d\d+$/.test(target) ? Number(target.slice(1)) : undefined;
    let el: DeviceElementInfo | undefined;
    if (ref !== undefined) {
      el = state.lastTree[ref];
      if (!el) throw new Error(`No element ${target as string}; refs come from the latest tree().`);
    } else {
      const label = typeof target === "string" ? target : str(o.label);
      if (!label) throw new Error('tap() needs a label, a ref like "d3", or {x, y} fractions.');
      if (!s.canInspect)
        throw new Error(
          "This target's elements can't be read; tap({x, y}) with fractions from a screenshot.",
        );
      state.lastTree = await s.elements();
      el = findElement(state.lastTree, label, num(o.nth) ?? 0);
      if (!el)
        throw new Error(`No element labelled "${label}". Call tree() to see what's on screen.`);
    }
    return { x: el.x + el.w / 2, y: el.y + el.h / 2, what: `${el.role} "${el.label}"` };
  };

  const mark = (x: number, y: number): void => {
    const rec = state.recording;
    if (!rec) return;
    const size = rec.native ?? (rec.frames?.[0] ? rec.frames[0] : undefined);
    if (size)
      rec.events.push({ t: Date.now(), kind: "click", x: x * size.width, y: y * size.height });
  };

  const api: Record<string, (...args: unknown[]) => Promise<unknown>> = {
    async devices() {
      const list = await handler.list();
      if (!list.length) return "No simulators, emulators or windows found.";
      return list.map(describeTarget).join("\n");
    },

    async use(id) {
      if (typeof id !== "string" || !id)
        throw new Error("use(id) needs an id or name from devices().");
      if (state.recording) throw new Error("Stop the recording before switching targets.");
      const list = await handler.list();
      const want = id.toLowerCase();
      const t =
        list.find((d) => d.id === id) ??
        list.find((d) => d.name.toLowerCase() === want || d.app?.toLowerCase() === want) ??
        list.find((d) => `${d.name} ${d.app ?? ""}`.toLowerCase().includes(want));
      if (!t) throw new Error(`No target "${id}". devices() lists them.`);
      state.session = await handler.open(t.id);
      state.lastTree = [];
      return `Using ${describeTarget(t)}${state.session.canInput ? "" : " (view only: no input)"}.`;
    },

    async tree() {
      const s = await current();
      if (!s.canInspect)
        return "This target's elements can't be read; use screenshot() and tap({x, y}).";
      state.lastTree = await s.elements();
      const lines = state.lastTree
        .map((e, i) => ({ e, i }))
        .filter(({ e }) => e.label)
        .map(
          ({ e, i }) =>
            `d${i} ${e.role} "${e.label}" at (${(e.x + e.w / 2).toFixed(2)}, ${(e.y + e.h / 2).toFixed(2)})`,
        );
      return lines.length ? lines.join("\n") : "No labelled elements on screen.";
    },

    async tap(target) {
      const s = await current();
      needInput(s);
      const p = await resolvePoint(s, target);
      mark(p.x, p.y);
      await s.tap(p.x, p.y);
      await new Promise((r) => setTimeout(r, 300));
      return `Tapped ${p.what}.`;
    },

    async swipe(spec, ms) {
      const s = await current();
      needInput(s);
      const dirs: Record<string, [number, number, number, number]> = {
        up: [0.5, 0.75, 0.5, 0.25],
        down: [0.5, 0.25, 0.5, 0.75],
        left: [0.85, 0.5, 0.15, 0.5],
        right: [0.15, 0.5, 0.85, 0.5],
      };
      const o = obj(spec);
      const from = Array.isArray(o.from) ? o.from.map(Number) : undefined;
      const to = Array.isArray(o.to) ? o.to.map(Number) : undefined;
      const line =
        typeof spec === "string"
          ? dirs[spec]
          : from && to
            ? [from[0]!, from[1]!, to[0]!, to[1]!]
            : undefined;
      if (!line || line.some((n) => !Number.isFinite(n) || n < 0 || n > 1))
        throw new Error(
          'swipe() takes "up"/"down"/"left"/"right" or {from: [x, y], to: [x, y]} fractions.',
        );
      mark(line[0]!, line[1]!);
      await s.swipe(line[0]!, line[1]!, line[2]!, line[3]!, num(ms) ?? 300);
      await new Promise((r) => setTimeout(r, 300));
      return `Swiped ${typeof spec === "string" ? spec : "along the path"}.`;
    },

    async type(text) {
      if (typeof text !== "string") throw new Error("type(text) needs a string.");
      const s = await current();
      needInput(s);
      await s.type(text);
      return `Typed ${text.length} character(s).`;
    },

    async key(name) {
      if (name !== "enter" && name !== "backspace")
        throw new Error('key() takes "enter" or "backspace".');
      const s = await current();
      needInput(s);
      await s.key(name);
      return `Pressed ${name}.`;
    },

    async screenshot() {
      const s = await current();
      const data = await s.screenshot();
      const ext = data[0] === 0x89 ? "png" : "jpg";
      const out = path.join(outDir, `shot-${Date.now()}-${shots.length + 1}.${ext}`);
      await mkdir(outDir, { recursive: true });
      await writeFile(out, data);
      shots.push({ path: out, data });
      return `Saved ${out}`;
    },

    async record(opts) {
      const s = await current();
      const o = obj(opts);
      const first = await s.screenshot();
      signal.throwIfAborted();
      await mkdir(outDir, { recursive: true });
      const size = imageSize(first) ?? { width: 1170, height: 2532 };
      const title = str(o.title);
      const rec: DeviceRecording = {
        session: s,
        startedAt: Date.now(),
        events: [],
        ...(title
          ? {
              intro: {
                title,
                lines: Array.isArray(o.steps) ? o.steps.map(String).slice(0, 6) : undefined,
              },
            }
          : {}),
        dir: await mkdtemp(path.join(outDir, "rec-")),
      };
      try {
        const { dir } = rec;
        const native = await s.startRecording?.(path.join(dir, "clip.mp4"));
        // Don't count native encoder startup as footage; taps and captions use this clock.
        rec.startedAt = Date.now();
        if (native) {
          rec.native = { rec: native, ...size };
        } else {
          rec.frames = [];
          const add = async (data: Buffer): Promise<void> => {
            const frames = rec.frames!;
            if (frames.length >= MAX_POLLED_FRAMES) {
              clearInterval(rec.timer);
              return;
            }
            const sz = imageSize(data) ?? size;
            const file = path.join(dir, `f-${String(frames.length + 1).padStart(6, "0")}.img`);
            await writeFile(file, data);
            frames.push({ file, t: Date.now(), ...sz });
          };
          await add(first);
          // One capture at a time: a slow screenshot just lowers the frame rate.
          rec.timer = setInterval(() => {
            rec.polling ??= s
              .screenshot()
              .then(add)
              .catch(() => {})
              .finally(() => (rec.polling = undefined));
          }, FRAME_POLL_MS);
          rec.timer.unref();
        }
        const cancel = () => {
          if (state.recording === rec) void state.cancelRecording();
        };
        const deadline = setTimeout(cancel, MAX_RECORDING_MS);
        deadline.unref();
        runSignal.addEventListener("abort", cancel, { once: true });
        rec.disarm = () => {
          clearTimeout(deadline);
          runSignal.removeEventListener("abort", cancel);
        };
      } catch (error) {
        await discardRecording(rec);
        throw error;
      }
      state.recording = rec;
      // Cancellation can land while the native encoder is starting.
      if (signal.aborted || runSignal.aborted) {
        await state.cancelRecording();
        return "Recording cancelled.";
      }
      return "Recording. Use note(text) for captions, then stop().";
    },

    async note(text) {
      if (typeof text !== "string" || !text.trim()) throw new Error("note(text) needs a caption.");
      if (!state.recording) return "Not recording; call record() first.";
      state.recording.events.push({ t: Date.now(), kind: "note", text: text.trim().slice(0, 140) });
      return "Noted.";
    },

    async stop(opts) {
      const rec = state.takeRecording();
      if (!rec) return "Not recording.";
      await rec.polling;
      const stoppedAt = Date.now();
      try {
        let source: ReelSource;
        if (rec.native) {
          const clip = await rec.native.rec.stop();
          source = {
            kind: "video",
            path: clip.path,
            durationMs: stoppedAt - rec.startedAt,
            width: rec.native.width,
            height: rec.native.height,
          };
        } else {
          if (!rec.frames?.length) throw new Error("The recording captured no frames.");
          source = { kind: "frames", frames: rec.frames };
        }
        const o = obj(opts);
        const verdict = str(o.verdict);
        const tone: SlideTone | undefined =
          verdict === "pass" || verdict === "fail" || verdict === "partial" ? verdict : undefined;
        const outroTitle = str(o.title);
        const base = path.join(outDir, `video-${Date.now()}`);
        const out = await state.withCompositor((m) =>
          renderReel(
            {
              source,
              events: rec.events,
              startedAt: rec.startedAt,
              stoppedAt,
              intro: rec.intro,
              outro:
                outroTitle || tone
                  ? {
                      title: outroTitle ?? (tone === "pass" ? "Works" : "Needs work"),
                      tone: tone ?? "neutral",
                      lines: Array.isArray(o.lines) ? o.lines.map(String) : undefined,
                    }
                  : undefined,
            },
            { newPage: (w, h) => m.scratchPage(w, h), outBase: base },
          ),
        );
        videos.push({
          path: out.path,
          poster: out.poster,
          durationMs: out.durationMs,
          mediaType: out.mediaType,
          width: out.width,
          height: out.height,
        });
        return `Saved video ${out.path} (${(out.durationMs / 1000).toFixed(1)} s; poster ${out.poster})`;
      } finally {
        await rm(rec.dir, { recursive: true, force: true }).catch(() => {});
      }
    },

    async wait(ms) {
      await new Promise((r) => setTimeout(r, Math.max(0, Math.min(num(ms) ?? 0, 30_000))));
      return null;
    },

    async evaluate() {
      throw new Error("evaluate() is for web pages; this is the device tool.");
    },
    async fetch() {
      throw new Error("fetch() is for web pages; this is the device tool.");
    },
  };

  return async (name, args) => {
    const fn = Object.hasOwn(api, name) ? api[name] : undefined;
    if (!fn) throw new Error(`Unknown device function ${name}.`);
    if (name === "record") return state.startRecording(() => fn(...args));
    return fn(...args);
  };
}

const DESCRIPTION = `Drive a booted iOS Simulator, Android emulator or native desktop window via async JS. Return or log() results. Target and recording persist across calls.
devices() → ids; use(id or name) selects one (default first booted phone)
tree() → labels and refs. Target: label, ref "d3" or {x,y}; positions are screen fractions 0..1.
tap(target), swipe("up"|"down"|"left"|"right" or {from:[x,y],to:[x,y]},ms), type(text), key("enter"|"backspace"), wait(ms)
screenshot() → path and attached image
record({title,steps}) starts video; note(text) captions it; stop({verdict:"pass"|"fail"|"partial",title,lines}) saves with taps and captions.`;

const DeviceParams = z.object({
  code: z.string().min(1).describe("Async function body; use await and return"),
});

const pretty = (v: unknown): string => {
  try {
    return typeof v === "string" ? v : (JSON.stringify(v, null, 2) ?? String(v));
  } catch {
    return String(v);
  }
};

export function createDeviceTool(
  cwd: string,
  handler: DeviceHandler,
  state: DeviceState = new DeviceState(),
): AgentTool<typeof DeviceParams> {
  return {
    name: "device",
    description: DESCRIPTION,
    parameters: DeviceParams,
    executionMode: "sequential",
    timeoutMs: DEVICE_SCRIPT_TIMEOUT_MS + 60_000,
    async execute(args, context: ToolContext): Promise<string | StructuredToolResult> {
      if (context.signal.aborted) return "Device script aborted before it started.";
      const shots: { path: string; data: Buffer }[] = [];
      const videos: Video[] = [];
      const names = [...DEVICE_API_NAMES];
      const outcome = await runBrowserScript(
        args.code,
        names,
        createDeviceApi(cwd, handler, state, shots, videos, context.signal, context.runSignal),
        {
          timeoutMs: DEVICE_SCRIPT_TIMEOUT_MS,
          signal: context.signal,
        },
      );
      if (context.signal.aborted || outcome.timedOut) await state.cancelRecording();
      const sections: string[] = [];
      if (outcome.logs.length) sections.push(`Log:\n${outcome.logs.join("\n")}`);
      if (outcome.error) sections.push(`Script failed: ${outcome.error}`);
      else if (outcome.result) sections.push(`Result: ${pretty(outcome.result.value)}`);
      let text = sections.join("\n\n") || "Done (no return value or logs).";
      if (text.length > MAX_DEVICE_OUTPUT)
        text = `${text.slice(0, MAX_DEVICE_OUTPUT)}\n… output cut. Filter inside the script and return only what you need.`;
      if (state.recording)
        text += `\n\nRecording in progress (${Math.round((Date.now() - state.recording.startedAt) / 1000)} s); call stop() to save it.`;

      const videoBlock = videos.length
        ? [{ type: "text" as const, text: `Videos → ${videos.map((v) => v.path).join(", ")}` }]
        : [];
      if (!shots.length)
        return videos.length
          ? { content: [...videoBlock, { type: "text", text }], details: { videos } }
          : text;
      const attached = shots.slice(0, MAX_DEVICE_IMAGES);
      const images: { type: "image"; mediaType: string; data: string }[] = [];
      const imagePreviews: { base64: string; mediaType: string; path: string }[] = [];
      for (const shot of attached) {
        const type = shot.data[0] === 0x89 ? "image/png" : "image/jpeg";
        const { buffer, mediaType } = await shrinkToFit(shot.data, type);
        images.push({ type: "image", mediaType, data: buffer.toString("base64") });
        const preview = await downscaleForPreview(buffer);
        imagePreviews.push({ base64: preview.toString("base64"), mediaType, path: shot.path });
      }
      return {
        content: [
          { type: "text", text: `Screenshots → ${attached.map((s) => s.path).join(", ")}` },
          ...videoBlock,
          { type: "text", text },
          ...images,
        ],
        details: videos.length ? { imagePreviews, videos } : { imagePreviews },
      };
    },
  };
}
