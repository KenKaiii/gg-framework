import { describe, expect, it } from "vitest";
import type { Runner } from "./devices.js";
import {
  appleString,
  createWindowDriver,
  listWindows,
  MAC_PERMISSION_HINT,
  parseMacElements,
  parseMacWindows,
  parseWindowsWindows,
  parseWmctrl,
  psString,
  sendKeysText,
  windowTarget,
} from "./windows.js";

// Shape of MAC_LIST_WINDOWS_JXA output on macOS 26 (Screen Recording allowed).
const MAC_LIST = JSON.stringify([
  {
    id: 812,
    app: "Simulator",
    title: "iPhone 17",
    pid: 4410,
    b: { X: 40, Y: 60, Width: 456, Height: 990 },
  },
  { id: 90, app: "Finder", title: "", pid: 300, b: { X: 0, Y: 0, Width: 20, Height: 20 } },
  {
    id: 77,
    app: "TextEdit",
    title: "Untitled",
    pid: 512,
    b: { X: 300, Y: 200, Width: 800, Height: 600 },
  },
]);

describe("window lists", () => {
  it("parses macOS windows and drops tiny ones", () => {
    const list = parseMacWindows(MAC_LIST);
    expect(list.map((w) => w.id)).toEqual(["812", "77"]);
    expect(list[0]).toMatchObject({
      app: "Simulator",
      pid: 4410,
      bounds: { x: 40, y: 60, width: 456, height: 990 },
    });
    expect(parseMacWindows("not json")).toEqual([]);
    expect(windowTarget(list[1]!)).toEqual({
      id: "win:77",
      name: "Untitled",
      kind: "window",
      app: "TextEdit",
    });
  });

  it("parses PowerShell output, one window or many", () => {
    expect(
      parseWindowsWindows('{"id":132456,"app":"notepad","title":"a.txt - Notepad","pid":88}'),
    ).toEqual([{ id: "132456", app: "notepad", title: "a.txt - Notepad", pid: 88 }]);
    expect(
      parseWindowsWindows(
        '[{"id":1,"app":"a","title":"A","pid":2},{"id":3,"app":"b","title":"B","pid":4}]',
      ),
    ).toHaveLength(2);
    expect(parseWindowsWindows("")).toEqual([]);
  });

  it("parses wmctrl -lpG and skips sticky panels", () => {
    const text = `0x02a00003 -1 1200 0 0 1920 32 host Top Panel
0x04400007  0 4521 120 80 1024 700 host Firefox — Home`;
    expect(parseWmctrl(text)).toEqual([
      {
        id: "0x04400007",
        app: "",
        title: "Firefox — Home",
        pid: 4521,
        bounds: { x: 120, y: 80, width: 1024, height: 700 },
      },
    ]);
  });

  it("lists through osascript on macOS and returns nothing when it fails", async () => {
    const calls: string[][] = [];
    const run: Runner = async (cmd, args) => {
      calls.push([cmd, ...args.slice(0, 2)]);
      return { stdout: Buffer.from(MAC_LIST), stderr: "" };
    };
    expect(await listWindows(run, "darwin")).toHaveLength(2);
    expect(calls[0]).toEqual(["osascript", "-l", "JavaScript"]);
    const failing: Runner = async () => {
      throw new Error("boom");
    };
    expect(await listWindows(failing, "darwin")).toEqual([]);
  });
});

describe("window drivers", () => {
  const win = {
    id: "77",
    app: "TextEdit",
    title: "Untitled",
    pid: 512,
    bounds: { x: 300, y: 200, width: 800, height: 600 },
  };

  it("clicks at the window's point on macOS and explains a permission refusal", async () => {
    const scripts: string[] = [];
    const run: Runner = async (cmd, args) => {
      if (cmd === "osascript" && args[0] === "-l")
        return { stdout: Buffer.from(MAC_LIST), stderr: "" };
      scripts.push(args.at(-1)!);
      return { stdout: Buffer.alloc(0), stderr: "" };
    };
    const d = createWindowDriver(win, { run, platform: "darwin" });
    await d.tap(0.5, 0.25);
    expect(scripts[0]).toContain("unix id is 512");
    expect(scripts[0]).toContain("click at {700, 350}");
    await d.type('say "hi"');
    expect(scripts[1]).toContain('keystroke "say \\"hi\\""');
    const denied: Runner = async () => {
      throw new Error(
        "System Events got an error: osascript is not allowed assistive access. (-1719)",
      );
    };
    await expect(
      createWindowDriver(win, { run: denied, platform: "darwin" }).key("enter"),
    ).rejects.toThrow(MAC_PERMISSION_HINT);
  });

  it("captures with screencapture -l and reads the file", async () => {
    let args: readonly string[] = [];
    const run: Runner = async (cmd, a) => {
      args = a;
      const { writeFile } = await import("node:fs/promises");
      await writeFile(a.at(-1)!, "PNGDATA");
      return { stdout: Buffer.alloc(0), stderr: "" };
    };
    const shot = await createWindowDriver(win, { run, platform: "darwin" }).screenshot();
    expect(shot.toString()).toBe("PNGDATA");
    expect(args.slice(0, 5)).toEqual(["-x", "-o", "-l77", "-t", "png"]);
  });

  it("drives Windows through PowerShell with PrintWindow and SendKeys", async () => {
    const scripts: string[] = [];
    const run: Runner = async (_cmd, a) => {
      scripts.push(a.at(-1)!);
      return { stdout: Buffer.alloc(0), stderr: "" };
    };
    const d = createWindowDriver(
      { id: "132456", app: "notepad", title: "a", pid: 1 },
      { run, platform: "win32" },
    );
    expect(d.canInspect).toBe(false);
    await d.tap(0.1, 0.2);
    expect(scripts[0]).toContain("SetForegroundWindow([IntPtr]132456)");
    await d.type("1+1 (x)");
    expect(scripts[1]).toContain("SendWait('1{+}1 {(}x{)}')");
    await d.type('say "hi" `$x\\y\nit\'s');
    expect(scripts[2]).toContain("SendWait('say \"hi\" `$x\\y{ENTER}it''s')");
  });

  it("turns box points into fractions of the window", () => {
    const els = parseMacElements(
      JSON.stringify({
        window: { x: 100, y: 100, w: 400, h: 200 },
        elements: [{ role: "AXButton", label: " Save ", x: 300, y: 200, w: 100, h: 50 }],
      }),
    );
    expect(els).toEqual([{ role: "Button", label: "Save", x: 0.5, y: 0.5, w: 0.25, h: 0.25 }]);
  });

  it("quotes text for AppleScript and SendKeys", () => {
    expect(appleString('a\\b"c')).toBe('"a\\\\b\\"c"');
    expect(sendKeysText("%^~{}[]")).toBe("{%}{^}{~}{{}{}}{[}{]}");
    expect(psString("it\u2019s 'a' \\ \"b\" $c")).toBe("'it\u2019\u2019s ''a'' \\ \"b\" $c'");
  });
});
