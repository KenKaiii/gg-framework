import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  adbInputText,
  createDriver,
  detectTools,
  findExecutable,
  imageType,
  listDevices,
  parseAdbDevices,
  parseIdbTree,
  parseSimctlDevices,
  parseUiAutomator,
  pngSize,
  type Runner,
} from "./devices.js";

// Recorded from `xcrun simctl list devices booted -j` (Xcode 26), one simulator booted.
const SIMCTL_BOOTED = `{
  "devices" : {
    "com.apple.CoreSimulator.SimRuntime.iOS-26-1" : [
      {
        "lastBootedAt" : "2026-10-22T05:51:34Z",
        "dataPath" : "/Users/me/Library/Developer/CoreSimulator/Devices/CB3A9C09-6D17-4274-974F-16EB127787B1/data",
        "dataPathSize" : 3497353216,
        "logPath" : "/Users/me/Library/Logs/CoreSimulator/CB3A9C09-6D17-4274-974F-16EB127787B1",
        "udid" : "CB3A9C09-6D17-4274-974F-16EB127787B1",
        "isAvailable" : true,
        "deviceTypeIdentifier" : "com.apple.CoreSimulator.SimDeviceType.iPhone-17-Pro",
        "state" : "Booted",
        "name" : "iPhone 17 Pro"
      }
    ],
    "com.apple.CoreSimulator.SimRuntime.watchOS-26-0" : [
      { "udid" : "W1", "state" : "Booted", "name" : "Apple Watch" }
    ],
    "com.apple.CoreSimulator.SimRuntime.iOS-18-5" : [

    ]
  }
}`;

// `adb devices -l` with an emulator, an offline device and the daemon's start lines.
const ADB_DEVICES = `* daemon not running; starting now at tcp:5037
* daemon started successfully
List of devices attached
emulator-5554          device product:sdk_gphone64_arm64 model:sdk_gphone64_arm64 device:emu64a transport_id:1
R58M123ABC             offline transport_id:2
`;

// `idb ui describe-all --json` (fb-idb 1.1): one array, frames in points.
const IDB_TREE = JSON.stringify([
  {
    AXFrame: "{{0, 0}, {402, 874}}",
    frame: { x: 0, y: 0, width: 402, height: 874 },
    role_description: "application",
    AXLabel: "Coffee",
    type: "Application",
    role: "AXApplication",
    AXValue: null,
    enabled: true,
  },
  {
    AXFrame: "{{20, 100}, {362, 44}}",
    frame: { x: 20, y: 100, width: 362, height: 44 },
    role_description: "button",
    AXLabel: "Order a latte",
    type: "Button",
    role: "AXButton",
    AXValue: null,
    enabled: true,
  },
  {
    frame: { x: 20, y: 200, width: 0, height: 20 },
    AXLabel: "zero width",
    type: "StaticText",
  },
  {
    frame: { x: 20, y: 300, width: 100, height: 20 },
    AXLabel: null,
    AXValue: "42",
    type: "StaticText",
  },
]);

// `uiautomator dump /dev/tty`, trimmed: the dump ends with its own status line.
const UIAUTOMATOR = `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0"><node index="0" text="" resource-id="" class="android.widget.FrameLayout" package="com.example" content-desc="" bounds="[0,0][1080,2400]"><node index="0" text="Order &amp; pay" resource-id="com.example:id/order" class="android.widget.Button" package="com.example" content-desc="" bounds="[60,300][1020,420]" /><node index="1" text="" resource-id="" class="android.widget.ImageView" package="com.example" content-desc="Profile photo" bounds="[60,500][300,740]" /></node></hierarchy>UI hierchary dumped to: /dev/tty`;

const PNG_HEADER = Buffer.from("89504e470d0a1a0a0000000d49484452000004b200000a2e0806000000", "hex");

describe("device tool output", () => {
  it("lists booted iOS simulators only", () => {
    expect(parseSimctlDevices(SIMCTL_BOOTED)).toEqual([
      { platform: "ios", id: "CB3A9C09-6D17-4274-974F-16EB127787B1", name: "iPhone 17 Pro" },
    ]);
    expect(parseSimctlDevices("not json")).toEqual([]);
  });

  it("lists running Android devices, not offline ones", () => {
    expect(parseAdbDevices(ADB_DEVICES)).toEqual([
      { platform: "android", id: "emulator-5554", name: "sdk gphone64 arm64" },
    ]);
  });

  it("reads an iOS accessibility tree as fractions of the screen", () => {
    const { elements, screen } = parseIdbTree(IDB_TREE);
    expect(screen).toEqual({ x: 0, y: 0, width: 402, height: 874 });
    expect(elements).toHaveLength(2);
    expect(elements[0]).toMatchObject({ role: "Button", label: "Order a latte" });
    expect(elements[0]!.x).toBeCloseTo(20 / 402);
    expect(elements[0]!.w).toBeCloseTo(362 / 402);
    expect(elements[1]!.label).toBe("42");
    // Older idb: one object per line, with log noise.
    const lines = (JSON.parse(IDB_TREE) as unknown[]).map((o) => JSON.stringify(o)).join("\n");
    expect(parseIdbTree(`warning: something\n${lines}`).elements).toHaveLength(2);
  });

  it("reads an Android view dump as fractions of the screen", () => {
    const { elements, screen } = parseUiAutomator(UIAUTOMATOR);
    expect(screen).toEqual({ width: 1080, height: 2400 });
    expect(elements.map((e) => [e.role, e.label])).toEqual([
      ["FrameLayout", ""],
      ["Button", "Order & pay"],
      ["ImageView", "Profile photo"],
    ]);
    expect(elements[1]!.y).toBeCloseTo(300 / 2400);
  });

  it("reads a PNG's size and quotes typed text for adb", () => {
    expect(pngSize(PNG_HEADER)).toEqual({ width: 1202, height: 2606 });
    expect(pngSize(Buffer.from("nope"))).toBeNull();
    expect(imageType(PNG_HEADER)).toBe("image/png");
    expect(imageType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(imageType(Buffer.from("text"))).toBeNull();
    expect(adbInputText("it's 100% fine")).toBe(`'it'\\''s%s100\\%%sfine'`);
  });
});

function recorder(outputs: Record<string, string | Buffer>) {
  const calls: string[][] = [];
  const run: Runner = async (cmd, args) => {
    calls.push([path.basename(cmd), ...args]);
    const key = Object.keys(outputs).find((k) =>
      [path.basename(cmd), ...args].join(" ").includes(k),
    );
    if (key === undefined) throw new Error(`unexpected: ${cmd} ${args.join(" ")}`);
    const out = outputs[key]!;
    return { stdout: Buffer.isBuffer(out) ? out : Buffer.from(out), stderr: "" };
  };
  return { run, calls };
}

describe("device drivers", () => {
  it("drives the iOS Simulator: screenshots by simctl, taps in points by idb", async () => {
    const { run, calls } = recorder({
      "simctl io": PNG_HEADER,
      "describe-all": IDB_TREE,
      "ui tap": "",
      "ui text": "",
    });
    const device = { platform: "ios" as const, id: "U1", name: "iPhone" };
    const driver = createDriver(device, { simctl: true, idb: "/bin/idb", adb: null }, { run });
    expect(driver.canInput).toBe(true);
    expect(pngSize(await driver.screenshot())).toEqual({ width: 1202, height: 2606 });
    await driver.tap(0.5, 0.25);
    await driver.type("hi there");
    expect(calls).toContainEqual(["xcrun", "simctl", "io", "U1", "screenshot", "--type=jpeg", "-"]);
    expect(calls).toContainEqual(["idb", "ui", "tap", "--udid", "U1", "201", "219"]);
    expect(calls).toContainEqual(["idb", "ui", "text", "--udid", "U1", "hi there"]);
  });

  it("without idb, the iOS Simulator is view-only", async () => {
    const { run } = recorder({});
    const driver = createDriver(
      { platform: "ios", id: "U1", name: "iPhone" },
      { simctl: true, idb: null, adb: null },
      { run },
    );
    expect(driver.canInput).toBe(false);
    expect(await driver.elements()).toEqual([]);
    await expect(driver.tap(0.5, 0.5)).rejects.toThrow("idb");
  });

  it("drives an Android emulator in pixels through adb", async () => {
    const { run, calls } = recorder({
      "wm size": "Physical size: 1080x2400\n",
      "input tap": "",
      "input swipe": "",
      "input text": "",
    });
    const driver = createDriver(
      { platform: "android", id: "emulator-5554", name: "Pixel" },
      { simctl: false, idb: null, adb: "/sdk/adb" },
      { run },
    );
    await driver.tap(0.5, 0.5);
    await driver.swipe(0.5, 0.8, 0.5, 0.2, 300);
    await driver.type("a b");
    expect(calls).toContainEqual([
      "adb",
      "-s",
      "emulator-5554",
      "shell",
      "input",
      "tap",
      "540",
      "1200",
    ]);
    expect(calls).toContainEqual([
      "adb",
      "-s",
      "emulator-5554",
      "shell",
      "input",
      "swipe",
      "540",
      "1920",
      "540",
      "480",
      "300",
    ]);
    expect(calls).toContainEqual([
      "adb",
      "-s",
      "emulator-5554",
      "shell",
      "input",
      "text",
      "'a%sb'",
    ]);
  });

  it("finds tools and devices", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "gg-tools-"));
    try {
      const name = process.platform === "win32" ? "adb.exe" : "adb";
      await fs.writeFile(path.join(dir, name), "");
      await fs.chmod(path.join(dir, name), 0o755);
      const env = { PATH: dir, PATHEXT: ".EXE" };
      expect(findExecutable("adb", [], env)).toBe(path.join(dir, name));
      expect(findExecutable("idb", [], env)).toBeNull();
      const { run } = recorder({
        "--find simctl": "/x/simctl",
        "devices -l": ADB_DEVICES,
        "list devices": SIMCTL_BOOTED,
      });
      const tools = await detectTools(run, env);
      expect(tools.adb).toBe(path.join(dir, name));
      expect(tools.simctl).toBe(process.platform === "darwin");
      const devices = await listDevices(tools, run);
      expect(devices.map((d) => d.platform)).toEqual(
        process.platform === "darwin" ? ["ios", "android"] : ["android"],
      );
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
