// Phone simulators and emulators for the live preview's device mirror, driven
// through the platform's own tools (no npm packages): `xcrun simctl` for the
// iOS Simulator, `idb` for its taps and accessibility tree, and `adb` for
// Android emulators. Every parser here takes recorded tool output.
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export type DevicePlatform = "ios" | "android";

export interface Device {
  platform: DevicePlatform;
  /** The simulator's UDID or the emulator's serial. */
  id: string;
  name: string;
}

/** An accessibility element, its box as fractions (0..1) of the screen. */
export interface DeviceElement {
  role: string;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface DeviceTools {
  /** `xcrun simctl` works (Xcode is installed). */
  simctl: boolean;
  /** `idb`, for iOS taps, typing and the accessibility tree. */
  idb: string | null;
  /** `adb`, for Android emulators. */
  adb: string | null;
}

export type Runner = (
  cmd: string,
  args: readonly string[],
  opts?: { timeoutMs?: number },
) => Promise<{ stdout: Buffer; stderr: string }>;

export const runTool: Runner = (cmd, args, opts = {}) =>
  new Promise((resolve, reject) => {
    execFile(
      cmd,
      [...args],
      {
        encoding: "buffer",
        maxBuffer: 64 * 1024 * 1024,
        timeout: opts.timeoutMs ?? 15_000,
        windowsHide: true,
      },
      (err, stdout, stderr) => {
        if (err) {
          const why = stderr.toString("utf8").trim().split("\n").slice(-3).join(" ");
          reject(new Error(why || err.message));
          return;
        }
        resolve({ stdout, stderr: stderr.toString("utf8") });
      },
    );
  });

/** An executable on PATH (or a listed extra place), or null. */
export function findExecutable(
  name: string,
  extra: readonly string[] = [],
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  const exts = process.platform === "win32" ? (env.PATHEXT ?? ".EXE;.CMD;.BAT").split(";") : [""];
  const dirs = [...(env.PATH ?? "").split(path.delimiter).filter(Boolean), ...extra];
  for (const dir of dirs) {
    for (const ext of exts) {
      const full = path.join(dir, name + ext.toLowerCase());
      try {
        fs.accessSync(full, fs.constants.X_OK);
        if (fs.statSync(full).isFile()) return full;
      } catch {
        /* not here */
      }
    }
  }
  return null;
}

/** Where Android's SDK keeps adb when it isn't on PATH. */
function androidSdkDirs(env: NodeJS.ProcessEnv): string[] {
  const roots = [env.ANDROID_HOME, env.ANDROID_SDK_ROOT].filter((r): r is string => Boolean(r));
  const home = os.homedir();
  if (process.platform === "darwin") roots.push(path.join(home, "Library", "Android", "sdk"));
  else if (process.platform === "win32" && env.LOCALAPPDATA)
    roots.push(path.join(env.LOCALAPPDATA, "Android", "Sdk"));
  else roots.push(path.join(home, "Android", "Sdk"));
  return roots.map((r) => path.join(r, "platform-tools"));
}

export async function detectTools(
  run: Runner = runTool,
  env: NodeJS.ProcessEnv = process.env,
): Promise<DeviceTools> {
  let simctl = false;
  if (process.platform === "darwin") {
    simctl = await run("xcrun", ["--find", "simctl"], { timeoutMs: 5000 }).then(
      () => true,
      () => false,
    );
  }
  return {
    simctl,
    idb: simctl ? findExecutable("idb", [], env) : null,
    adb: findExecutable("adb", androidSdkDirs(env), env),
  };
}

/** Booted simulators from `xcrun simctl list devices booted -j`. */
export function parseSimctlDevices(json: string): Device[] {
  let data: { devices?: Record<string, Array<{ udid?: string; name?: string; state?: string }>> };
  try {
    data = JSON.parse(json) as typeof data;
  } catch {
    return [];
  }
  const out: Device[] = [];
  for (const [runtime, list] of Object.entries(data.devices ?? {})) {
    // watchOS and tvOS simulators aren't phone apps' screens.
    if (!/SimRuntime\.iOS/i.test(runtime)) continue;
    for (const d of list) {
      if (d.state === "Booted" && d.udid)
        out.push({ platform: "ios", id: d.udid, name: d.name ?? d.udid });
    }
  }
  return out;
}

/** Running emulators and devices from `adb devices -l`. */
export function parseAdbDevices(text: string): Device[] {
  const out: Device[] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = /^(\S+)\s+device\b(.*)$/.exec(line.trim());
    if (!m) continue;
    const model = /\bmodel:(\S+)/.exec(m[2]!)?.[1]?.replace(/_/g, " ");
    out.push({ platform: "android", id: m[1]!, name: model ?? m[1]! });
  }
  return out;
}

export async function listDevices(tools: DeviceTools, run: Runner = runTool): Promise<Device[]> {
  const found: Device[] = [];
  if (tools.simctl) {
    const out = await run("xcrun", ["simctl", "list", "devices", "booted", "-j"]).catch(() => null);
    if (out) found.push(...parseSimctlDevices(out.stdout.toString("utf8")));
  }
  if (tools.adb) {
    const out = await run(tools.adb, ["devices", "-l"]).catch(() => null);
    if (out) found.push(...parseAdbDevices(out.stdout.toString("utf8")));
  }
  return found;
}

/** The image type of a screenshot (simctl sends JPEG, adb PNG). */
export function imageType(buf: Buffer): "image/png" | "image/jpeg" | null {
  if (buf.length >= 4 && buf.readUInt32BE(0) === 0x89504e47) return "image/png";
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  return null;
}

/** A PNG's pixel size from its header, or null. */
export function pngSize(png: Buffer): { width: number; height: number } | null {
  if (
    png.length < 24 ||
    png.readUInt32BE(0) !== 0x89504e47 ||
    png.toString("latin1", 12, 16) !== "IHDR"
  )
    return null;
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

interface Frame {
  x: number;
  y: number;
  width: number;
  height: number;
}

const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));

/**
 * `idb ui describe-all --json`: one JSON array (newer idb) or one object per
 * line. Boxes come in points; the application element gives the screen size.
 */
export function parseIdbTree(text: string): { elements: DeviceElement[]; screen: Frame | null } {
  let items: Array<Record<string, unknown>> = [];
  const trimmed = text.trim();
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    items = Array.isArray(parsed) ? (parsed as typeof items) : [parsed as Record<string, unknown>];
  } catch {
    for (const line of trimmed.split(/\r?\n/)) {
      try {
        items.push(JSON.parse(line) as Record<string, unknown>);
      } catch {
        /* a log line */
      }
    }
  }
  const frameOf = (item: Record<string, unknown>): Frame | null => {
    const f = item.frame as Partial<Frame> | undefined;
    if (!f || [f.x, f.y, f.width, f.height].some((n) => typeof n !== "number")) return null;
    return f as Frame;
  };
  const app = items.find((i) => i.type === "Application" || i.role === "AXApplication");
  const screen = (app && frameOf(app)) ?? null;
  const box = screen ?? { x: 0, y: 0, width: 0, height: 0 };
  const elements: DeviceElement[] = [];
  for (const item of items) {
    if (item === app) continue;
    const f = frameOf(item);
    if (!f || f.width <= 0 || f.height <= 0 || box.width <= 0 || box.height <= 0) continue;
    const label = [item.AXLabel, item.AXValue, item.title].find(
      (v): v is string => typeof v === "string" && v.trim() !== "",
    );
    const role = String(item.type ?? item.role_description ?? item.role ?? "element");
    elements.push({
      role,
      label: label?.trim() ?? "",
      x: clamp01((f.x - box.x) / box.width),
      y: clamp01((f.y - box.y) / box.height),
      w: clamp01(f.width / box.width),
      h: clamp01(f.height / box.height),
    });
  }
  return { elements, screen };
}

const unescapeXml = (s: string): string =>
  s
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_m, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, "&");

/** `uiautomator dump`: its nodes, boxes in pixels; the first node spans the screen. */
export function parseUiAutomator(xml: string): {
  elements: DeviceElement[];
  screen: { width: number; height: number } | null;
} {
  const nodes: Array<{ role: string; label: string; b: [number, number, number, number] }> = [];
  for (const m of xml.matchAll(/<node\b([^>]*?)\/?>/g)) {
    const attrs = new Map<string, string>();
    for (const a of m[1]!.matchAll(/([\w-]+)="([^"]*)"/g)) attrs.set(a[1]!, unescapeXml(a[2]!));
    const b = /^\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]$/.exec(attrs.get("bounds") ?? "");
    if (!b) continue;
    const cls = attrs.get("class") ?? "";
    nodes.push({
      role: cls.split(".").pop() || "View",
      label: attrs.get("text") || attrs.get("content-desc") || attrs.get("resource-id") || "",
      b: [Number(b[1]), Number(b[2]), Number(b[3]), Number(b[4])],
    });
  }
  if (nodes.length === 0) return { elements: [], screen: null };
  const width = Math.max(...nodes.map((n) => n.b[2]));
  const height = Math.max(...nodes.map((n) => n.b[3]));
  if (width <= 0 || height <= 0) return { elements: [], screen: null };
  const elements = nodes
    .filter((n) => n.b[2] > n.b[0] && n.b[3] > n.b[1])
    .map((n) => ({
      role: n.role,
      label: n.label,
      x: clamp01(n.b[0] / width),
      y: clamp01(n.b[1] / height),
      w: clamp01((n.b[2] - n.b[0]) / width),
      h: clamp01((n.b[3] - n.b[1]) / height),
    }));
  return { elements, screen: { width, height } };
}

/** Text for `adb shell input text`: spaces as %s, quoted for the device's shell. */
export function adbInputText(text: string): string {
  const spaced = text.replace(/%/g, "\\%").replace(/ /g, "%s");
  return `'${spaced.replace(/'/g, `'\\''`)}'`;
}

export interface DeviceDriver {
  device: Device;
  /** Taps, swipes and typing reach the device. */
  canInput: boolean;
  /** Its accessibility tree can be read (for picking). */
  canInspect: boolean;
  screenshot: () => Promise<Buffer>;
  elements: () => Promise<DeviceElement[]>;
  /** Positions are fractions (0..1) of the screen. */
  tap: (x: number, y: number) => Promise<void>;
  swipe: (x1: number, y1: number, x2: number, y2: number, ms: number) => Promise<void>;
  type: (text: string) => Promise<void>;
  key: (key: DeviceKey) => Promise<void>;
}

export type DeviceKey = "enter" | "backspace";
// USB HID usages, which idb's `ui key` takes.
const HID_KEYS: Record<DeviceKey, string> = { enter: "40", backspace: "42" };
const ANDROID_KEYS: Record<DeviceKey, string> = {
  enter: "KEYCODE_ENTER",
  backspace: "KEYCODE_DEL",
};

export interface DriverOptions {
  run?: Runner;
}

export function createDriver(
  device: Device,
  tools: DeviceTools,
  opts: DriverOptions = {},
): DeviceDriver {
  const run = opts.run ?? runTool;
  return device.platform === "ios"
    ? iosDriver(device, tools, run)
    : androidDriver(device, tools, run);
}

function iosDriver(device: Device, tools: DeviceTools, run: Runner): DeviceDriver {
  const idb = tools.idb;
  // Points, from the accessibility tree: what idb's taps are measured in.
  let screen: Frame | null = null;
  const points = async (): Promise<Frame | null> => {
    if (screen || !idb) return screen;
    const out = await run(idb, ["ui", "describe-all", "--udid", device.id, "--json"]);
    screen = parseIdbTree(out.stdout.toString("utf8")).screen;
    return screen;
  };
  const at = async (x: number, y: number): Promise<[string, string]> => {
    const s = await points();
    if (!s) throw new Error("Couldn't read the simulator's screen size.");
    return [String(Math.round(s.x + x * s.width)), String(Math.round(s.y + y * s.height))];
  };
  const needIdb = (): string => {
    if (!idb) throw new Error("Taps on the iOS Simulator need idb (pip install fb-idb).");
    return idb;
  };
  return {
    device,
    canInput: idb !== null,
    canInspect: idb !== null,
    // simctl writes to stdout with "-" (checked on Xcode 26); JPEG is ~8x smaller than PNG.
    screenshot: async () =>
      (await run("xcrun", ["simctl", "io", device.id, "screenshot", "--type=jpeg", "-"])).stdout,
    elements: async () => {
      if (!idb) return [];
      const out = await run(idb, ["ui", "describe-all", "--udid", device.id, "--json"]);
      const tree = parseIdbTree(out.stdout.toString("utf8"));
      if (tree.screen) screen = tree.screen;
      return tree.elements;
    },
    tap: async (x, y) => {
      const bin = needIdb();
      await run(bin, ["ui", "tap", "--udid", device.id, ...(await at(x, y))]);
    },
    swipe: async (x1, y1, x2, y2, ms) => {
      const bin = needIdb();
      const [a, b] = [await at(x1, y1), await at(x2, y2)];
      await run(bin, [
        "ui",
        "swipe",
        "--udid",
        device.id,
        "--duration",
        String(Math.max(0.05, ms / 1000)),
        ...a,
        ...b,
      ]);
    },
    type: async (text) => {
      const bin = needIdb();
      await run(bin, ["ui", "text", "--udid", device.id, text]);
    },
    key: async (key) => {
      const bin = needIdb();
      await run(bin, ["ui", "key", "--udid", device.id, HID_KEYS[key]]);
    },
  };
}

function androidDriver(device: Device, tools: DeviceTools, run: Runner): DeviceDriver {
  const adb = tools.adb;
  if (!adb) throw new Error("Android emulators need adb (Android SDK platform-tools).");
  const shell = (...args: string[]) => run(adb, ["-s", device.id, "shell", ...args]);
  let size: { width: number; height: number } | null = null;
  const px = async (x: number, y: number): Promise<[string, string]> => {
    if (!size) {
      const out = await shell("wm", "size");
      const m = /(\d+)x(\d+)\s*$/.exec(out.stdout.toString("utf8").trim());
      if (!m) throw new Error("Couldn't read the emulator's screen size.");
      size = { width: Number(m[1]), height: Number(m[2]) };
    }
    return [String(Math.round(x * size.width)), String(Math.round(y * size.height))];
  };
  return {
    device,
    canInput: true,
    canInspect: true,
    screenshot: async () =>
      (await run(adb, ["-s", device.id, "exec-out", "screencap", "-p"])).stdout,
    elements: async () => {
      const out = await run(adb, ["-s", device.id, "exec-out", "uiautomator", "dump", "/dev/tty"]);
      const tree = parseUiAutomator(out.stdout.toString("utf8"));
      if (tree.screen) size = tree.screen;
      return tree.elements;
    },
    tap: async (x, y) => {
      await shell("input", "tap", ...(await px(x, y)));
    },
    swipe: async (x1, y1, x2, y2, ms) => {
      const [a, b] = [await px(x1, y1), await px(x2, y2)];
      await shell("input", "swipe", ...a, ...b, String(Math.round(ms)));
    },
    type: async (text) => {
      await shell("input", "text", adbInputText(text));
    },
    key: async (key) => {
      await shell("input", "keyevent", ANDROID_KEYS[key]);
    },
  };
}
