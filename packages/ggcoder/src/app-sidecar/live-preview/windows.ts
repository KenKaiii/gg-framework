// Native desktop windows for the `device` tool: list, capture and drive them with
// the OS's own tools. macOS: JXA over CGWindowListCopyWindowInfo, `screencapture -l`
// and System Events. Windows: PowerShell with PrintWindow and SendKeys. Linux (X11):
// wmctrl, ImageMagick `import` and xdotool when present. Parsers take recorded output.
import { readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type {
  DeviceElementInfo,
  DeviceKeyName,
  DeviceSession,
  DeviceTarget,
} from "@kenkaiiii/gg-engine/internal/tools/device.js";
import { findExecutable, runTool, type Runner } from "./devices.js";
import { startWindowRecording } from "./window-recording.js";

export interface DesktopWindow {
  id: string;
  app: string;
  title: string;
  pid: number;
  /** Screen points (macOS, X11) or pixels (Windows); absent when the list doesn't say. */
  bounds?: { x: number; y: number; width: number; height: number };
}

export const MAC_PERMISSION_HINT =
  "macOS blocked this. Allow GG Coder in System Settings → Privacy & Security → Screen Recording " +
  "(to capture windows) and Accessibility (to click and type), then try again.";

// Window names need Screen Recording permission; without it they come back empty.
export const MAC_LIST_WINDOWS_JXA = `ObjC.import("CoreGraphics");
const raw = $.CGWindowListCopyWindowInfo($.kCGWindowListOptionOnScreenOnly | $.kCGWindowListExcludeDesktopElements, $.kCGNullWindowID);
const list = ObjC.deepUnwrap(ObjC.castRefToObject(raw)) || [];
JSON.stringify(list.filter((w) => w.kCGWindowLayer === 0).map((w) => ({
  id: w.kCGWindowNumber, app: w.kCGWindowOwnerName || "", title: w.kCGWindowName || "",
  pid: w.kCGWindowOwnerPID, b: w.kCGWindowBounds || {} })));`;

/** `MAC_LIST_WINDOWS_JXA` output: ordinary, visible windows of a usable size. */
export function parseMacWindows(json: string): DesktopWindow[] {
  let rows: Array<{
    id?: number;
    app?: string;
    title?: string;
    pid?: number;
    b?: { X?: number; Y?: number; Width?: number; Height?: number };
  }>;
  try {
    rows = JSON.parse(json) as typeof rows;
  } catch {
    return [];
  }
  const out: DesktopWindow[] = [];
  for (const r of rows) {
    const w = r.b?.Width ?? 0;
    const h = r.b?.Height ?? 0;
    if (typeof r.id !== "number" || w < 80 || h < 60) continue;
    out.push({
      id: String(r.id),
      app: r.app ?? "",
      title: r.title ?? "",
      pid: r.pid ?? 0,
      bounds: { x: r.b?.X ?? 0, y: r.b?.Y ?? 0, width: w, height: h },
    });
  }
  return out;
}

const PS_LIST =
  "Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle } | " +
  "ForEach-Object { [pscustomobject]@{ id = [int64]$_.MainWindowHandle; app = $_.ProcessName; title = $_.MainWindowTitle; pid = $_.Id } } | " +
  "ConvertTo-Json -Compress";

/** `PS_LIST` output: one object, or an array of them. */
export function parseWindowsWindows(json: string): DesktopWindow[] {
  let data: unknown;
  try {
    data = JSON.parse(json.trim() || "[]");
  } catch {
    return [];
  }
  const rows = (Array.isArray(data) ? data : [data]) as Array<{
    id?: number;
    app?: string;
    title?: string;
    pid?: number;
  }>;
  return rows
    .filter((r) => typeof r?.id === "number")
    .map((r) => ({ id: String(r.id), app: r.app ?? "", title: r.title ?? "", pid: r.pid ?? 0 }));
}

/** `wmctrl -lpG`: id, desktop, pid, x, y, width, height, host, title. */
export function parseWmctrl(text: string): DesktopWindow[] {
  const out: DesktopWindow[] = [];
  for (const line of text.split(/\r?\n/)) {
    const m =
      /^(0x[0-9a-f]+)\s+(-?\d+)\s+(\d+)\s+(-?\d+)\s+(-?\d+)\s+(\d+)\s+(\d+)\s+\S+\s*(.*)$/i.exec(
        line.trim(),
      );
    if (!m || m[2] === "-1") continue;
    out.push({
      id: m[1]!,
      app: "",
      title: m[8]!.trim(),
      pid: Number(m[3]),
      bounds: { x: Number(m[4]), y: Number(m[5]), width: Number(m[6]), height: Number(m[7]) },
    });
  }
  return out;
}

const psArgs = (script: string): string[] => [
  "-NoProfile",
  "-NonInteractive",
  "-ExecutionPolicy",
  "Bypass",
  "-Command",
  script,
];

export async function listWindows(
  run: Runner = runTool,
  platform: NodeJS.Platform = process.platform,
): Promise<DesktopWindow[]> {
  try {
    if (platform === "darwin") {
      const out = await run("osascript", ["-l", "JavaScript", "-e", MAC_LIST_WINDOWS_JXA]);
      return parseMacWindows(out.stdout.toString("utf8"));
    }
    if (platform === "win32") {
      const out = await run("powershell.exe", psArgs(PS_LIST));
      return parseWindowsWindows(out.stdout.toString("utf8"));
    }
    const wmctrl = findExecutable("wmctrl");
    if (!wmctrl) return [];
    return parseWmctrl((await run(wmctrl, ["-lpG"])).stdout.toString("utf8"));
  } catch {
    return [];
  }
}

export const windowTarget = (w: DesktopWindow): DeviceTarget => ({
  id: `win:${w.id}`,
  name: w.title || w.app || `Window ${w.id}`,
  kind: "window",
  app: w.app || undefined,
});

/** Quote a string for AppleScript. */
export const appleString = (s: string): string =>
  `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

/** Text for SendKeys: its special characters wrapped in braces. */
export const sendKeysText = (s: string): string => s.replace(/[+^%~(){}[\]]/g, (c) => `{${c}}`);
// Single-quoted so nothing expands; PowerShell also closes on the curly single quotes.
export const psString = (s: string): string =>
  `'${s.replace(/['\u2018\u2019\u201A\u201B]/g, (c) => c + c)}'`;

const MAC_KEYS: Record<DeviceKeyName, number> = { enter: 36, backspace: 51 };
const WIN_KEYS: Record<DeviceKeyName, string> = { enter: "{ENTER}", backspace: "{BACKSPACE}" };
const X_KEYS: Record<DeviceKeyName, string> = { enter: "Return", backspace: "BackSpace" };

// PrintWindow with PW_RENDERFULLCONTENT captures GPU-drawn windows that BitBlt shows black.
const WIN32_TYPES = `Add-Type -AssemblyName System.Drawing,System.Windows.Forms
Add-Type @"
using System; using System.Runtime.InteropServices;
public struct GgRect { public int Left, Top, Right, Bottom; }
public static class GgWin {
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out GgRect r);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr dc, uint f);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint x, uint y, uint d, UIntPtr e);
}
"@`;

const macElementsJxa = (
  pid: number,
  title: string,
): string => `const se = Application("System Events");
const p = se.processes.whose({ unixId: ${pid} })[0];
let w = p.windows[0];
const want = ${JSON.stringify(title)};
if (want) { const m = p.windows.whose({ name: want }); if (m.length) w = m[0]; }
const out = []; const wp = w.position(), ws = w.size();
const walk = (el, d) => {
  if (out.length >= 250 || d > 8) return;
  let kids = []; try { kids = el.uiElements(); } catch (e) {}
  for (const k of kids) {
    if (out.length >= 250) return;
    try {
      const pos = k.position(), sz = k.size();
      let label = ""; for (const f of ["title", "description", "name", "value"]) { try { const v = k[f](); if (typeof v === "string" && v.trim()) { label = v; break; } } catch (e) {} }
      out.push({ role: k.role(), label, x: pos[0], y: pos[1], w: sz[0], h: sz[1] });
    } catch (e) {}
    walk(k, d + 1);
  }
};
walk(w, 0);
JSON.stringify({ window: { x: wp[0], y: wp[1], w: ws[0], h: ws[1] }, elements: out });`;

/** `macElementsJxa` output, boxes as fractions of the window. */
export function parseMacElements(json: string): DeviceElementInfo[] {
  const data = JSON.parse(json) as {
    window: { x: number; y: number; w: number; h: number };
    elements: Array<{ role: string; label: string; x: number; y: number; w: number; h: number }>;
  };
  const win = data.window;
  if (!win || win.w <= 0 || win.h <= 0) return [];
  const c = (n: number): number => Math.min(1, Math.max(0, n));
  return data.elements
    .filter((e) => e.w > 0 && e.h > 0)
    .map((e) => ({
      role: String(e.role ?? "element").replace(/^AX/, ""),
      label: String(e.label ?? "").trim(),
      x: c((e.x - win.x) / win.w),
      y: c((e.y - win.y) / win.h),
      w: c(e.w / win.w),
      h: c(e.h / win.h),
    }));
}

const blocked = (err: unknown): boolean =>
  /not allowed|assistive|-1719|-25211|1002|could not create image|not permitted/i.test(
    err instanceof Error ? err.message : String(err),
  );

export interface WindowDriverOptions {
  run?: Runner;
  platform?: NodeJS.Platform;
  tmpDir?: string;
}

export function createWindowDriver(
  w: DesktopWindow,
  opts: WindowDriverOptions = {},
): DeviceSession {
  const run = opts.run ?? runTool;
  const platform = opts.platform ?? process.platform;
  const tmp = opts.tmpDir ?? os.tmpdir();
  const target = windowTarget(w);
  let seq = 0;
  const tmpFile = (): string =>
    path.join(tmp, `gg-window-${process.pid}-${Date.now()}-${++seq}.png`);
  const mac = async (fn: () => Promise<unknown>): Promise<void> => {
    try {
      await fn();
    } catch (err) {
      throw blocked(err) ? new Error(MAC_PERMISSION_HINT, { cause: err }) : err;
    }
  };
  const osa = (script: string) => run("osascript", ["-e", script]);
  const fresh = async (): Promise<DesktopWindow> =>
    (await listWindows(run, platform)).find((x) => x.id === w.id) ?? w;

  if (platform === "darwin") {
    const front = `tell application "System Events" to set frontmost of (first process whose unix id is ${w.pid}) to true`;
    return {
      target,
      canInput: true,
      canInspect: true,
      startRecording: (file) => startWindowRecording(w.id, w.pid, file),
      screenshot: async () => {
        const file = tmpFile();
        try {
          await mac(() => run("screencapture", ["-x", "-o", `-l${w.id}`, "-t", "png", file]));
          return await readFile(file);
        } finally {
          await rm(file, { force: true });
        }
      },
      elements: async () => {
        let json = "";
        await mac(async () => {
          json = (
            await run("osascript", ["-l", "JavaScript", "-e", macElementsJxa(w.pid, w.title)], {
              timeoutMs: 30_000,
            })
          ).stdout.toString("utf8");
        });
        return parseMacElements(json);
      },
      tap: async (x, y) => {
        const b = (await fresh()).bounds;
        if (!b) throw new Error("Couldn't find the window's position.");
        const px = Math.round(b.x + x * b.width);
        const py = Math.round(b.y + y * b.height);
        await mac(() =>
          osa(`${front}\ndelay 0.1\ntell application "System Events" to click at {${px}, ${py}}`),
        );
      },
      swipe: async () => {
        throw new Error("Swipes aren't supported on desktop windows; tap or use keys instead.");
      },
      type: async (text) => {
        await mac(() =>
          osa(
            `${front}\ndelay 0.1\ntell application "System Events" to keystroke ${appleString(text)}`,
          ),
        );
      },
      key: async (key) => {
        await mac(() =>
          osa(`${front}\ndelay 0.1\ntell application "System Events" to key code ${MAC_KEYS[key]}`),
        );
      },
    };
  }

  if (platform === "win32") {
    const hwnd = `[IntPtr]${Number(w.id)}`;
    const ps = (body: string) =>
      run("powershell.exe", psArgs(`${WIN32_TYPES}\n${body}`), { timeoutMs: 30_000 });
    return {
      target,
      canInput: true,
      canInspect: false,
      screenshot: async () => {
        const file = tmpFile();
        try {
          await ps(`$r = New-Object GgRect; [void][GgWin]::GetWindowRect(${hwnd}, [ref]$r)
$bmp = New-Object System.Drawing.Bitmap ([Math]::Max(1, $r.Right - $r.Left)), ([Math]::Max(1, $r.Bottom - $r.Top))
$g = [System.Drawing.Graphics]::FromImage($bmp); $dc = $g.GetHdc()
[void][GgWin]::PrintWindow(${hwnd}, $dc, 2); $g.ReleaseHdc($dc); $g.Dispose()
$bmp.Save(${JSON.stringify(file)}, [System.Drawing.Imaging.ImageFormat]::Png); $bmp.Dispose()`);
          return await readFile(file);
        } finally {
          await rm(file, { force: true });
        }
      },
      elements: async () => [],
      tap: async (x, y) => {
        await ps(`$r = New-Object GgRect; [void][GgWin]::GetWindowRect(${hwnd}, [ref]$r); [void][GgWin]::SetForegroundWindow(${hwnd})
$x = [int]($r.Left + ${x} * ($r.Right - $r.Left)); $y = [int]($r.Top + ${y} * ($r.Bottom - $r.Top))
[void][GgWin]::SetCursorPos($x, $y); Start-Sleep -Milliseconds 50
[GgWin]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero); [GgWin]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero)`);
      },
      swipe: async () => {
        throw new Error("Swipes aren't supported on desktop windows; tap or use keys instead.");
      },
      type: async (text) => {
        await ps(`[void][GgWin]::SetForegroundWindow(${hwnd}); Start-Sleep -Milliseconds 100
[System.Windows.Forms.SendKeys]::SendWait(${psString(sendKeysText(text).replace(/\r\n|\r|\n/g, "{ENTER}"))})`);
      },
      key: async (key) => {
        await ps(`[void][GgWin]::SetForegroundWindow(${hwnd}); Start-Sleep -Milliseconds 100
[System.Windows.Forms.SendKeys]::SendWait("${WIN_KEYS[key]}")`);
      },
    };
  }

  const xdotool = findExecutable("xdotool");
  const imp = findExecutable("import");
  const grim = findExecutable("grim");
  const needX = (): string => {
    if (!xdotool) throw new Error("Input to desktop windows on Linux needs xdotool.");
    return xdotool;
  };
  return {
    target,
    canInput: xdotool !== null,
    canInspect: false,
    screenshot: async () => {
      if (imp) return (await run(imp, ["-window", w.id, "png:-"])).stdout;
      const b = (await fresh()).bounds;
      if (grim && b)
        return (await run(grim, ["-g", `${b.x},${b.y} ${b.width}x${b.height}`, "-"])).stdout;
      throw new Error("Capturing a window on Linux needs ImageMagick (import) or grim.");
    },
    elements: async () => [],
    tap: async (x, y) => {
      const b = (await fresh()).bounds;
      if (!b) throw new Error("Couldn't find the window's position.");
      await run(needX(), [
        "windowactivate",
        "--sync",
        w.id,
        "mousemove",
        "--window",
        w.id,
        String(Math.round(x * b.width)),
        String(Math.round(y * b.height)),
        "click",
        "1",
      ]);
    },
    swipe: async () => {
      throw new Error("Swipes aren't supported on desktop windows; tap or use keys instead.");
    },
    type: async (text) => {
      await run(needX(), ["windowactivate", "--sync", w.id, "type", "--", text]);
    },
    key: async (key) => {
      await run(needX(), ["windowactivate", "--sync", w.id, "key", X_KEYS[key]]);
    },
  };
}
