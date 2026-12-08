import { EventEmitter } from "node:events";
import os from "node:os";
import path from "node:path";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { DeviceSession } from "@kenkaiiii/gg-engine/internal/tools/device.js";
import type { DeviceDriver, Runner } from "./devices.js";
import {
  createDeviceHandler,
  startAdbRecording,
  startSimRecording,
  type RecorderProcess,
} from "./device-handler.js";

class FakeChild extends EventEmitter implements RecorderProcess {
  stderr = new EventEmitter();
  signals: string[] = [];
  constructor(private readonly onKill: (sig: string) => void = () => {}) {
    super();
  }
  kill(sig?: NodeJS.Signals): boolean {
    this.signals.push(sig ?? "SIGTERM");
    this.onKill(sig ?? "SIGTERM");
    return true;
  }
}

describe("native recorders", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "gg-devrec-"));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("records the simulator as H.264 and stops with SIGINT", async () => {
    const file = path.join(dir, "clip.mp4");
    let argv: readonly string[] = [];
    const child = new FakeChild((sig) => {
      if (sig === "SIGINT") void writeFile(file, "mp4").then(() => child.emit("exit", 0));
    });
    const started = startSimRecording("SIM-1", file, (cmd, args) => {
      argv = [cmd, ...args];
      return child;
    });
    child.stderr.emit("data", Buffer.from("Recording started\n"));
    const rec = await started;
    expect(argv).toEqual([
      "xcrun",
      "simctl",
      "io",
      "SIM-1",
      "recordVideo",
      "--codec=h264",
      "--force",
      file,
    ]);
    expect(await rec.stop()).toEqual({ path: file });
    expect(child.signals).toEqual(["SIGINT"]);
  });

  it("fails clearly when simctl exits before recording", async () => {
    const child = new FakeChild();
    const started = startSimRecording("SIM-1", path.join(dir, "x.mp4"), () => child);
    child.stderr.emit("data", Buffer.from("Invalid device: SIM-1\n"));
    child.emit("exit", 1);
    await expect(started).rejects.toThrow(/Invalid device/);
  });

  it("interrupts screenrecord on the device, then pulls the clip", async () => {
    const calls: string[] = [];
    const child = new FakeChild();
    const run: Runner = async (_cmd, args) => {
      calls.push(args.slice(2).join(" "));
      if (args.includes("pkill")) setTimeout(() => child.emit("exit", 0), 5);
      return { stdout: Buffer.alloc(0), stderr: "" };
    };
    const rec = await startAdbRecording(
      "adb",
      "emulator-5554",
      path.join(dir, "a.mp4"),
      run,
      () => child,
      1,
    );
    await rec.stop();
    expect(calls).toEqual([
      "shell pkill -INT screenrecord",
      `pull /sdcard/gg-recording.mp4 ${path.join(dir, "a.mp4")}`,
      "shell rm -f /sdcard/gg-recording.mp4",
    ]);
  });
});

describe("createDeviceHandler", () => {
  const driver = (platform: "ios" | "android"): DeviceDriver => ({
    device: { platform, id: platform === "ios" ? "SIM-1" : "emu", name: "Phone" },
    canInput: true,
    canInspect: true,
    screenshot: async () => Buffer.alloc(0),
    elements: async () => [],
    tap: async () => {},
    swipe: async () => {},
    type: async () => {},
    key: async () => {},
  });

  it("lists phones then windows and opens each kind", async () => {
    const windowSession = {
      target: { id: "win:7", name: "Notes", kind: "window" },
    } as DeviceSession;
    const h = createDeviceHandler({
      detect: async () => ({ simctl: true, idb: "/idb", adb: null }),
      list: async () => [{ platform: "ios", id: "SIM-1", name: "iPhone 17" }],
      driver: () => driver("ios"),
      windows: async () => [{ id: "7", app: "Notes", title: "Notes", pid: 3 }],
      windowDriver: () => windowSession,
    });
    expect(await h.list()).toEqual([
      { id: "SIM-1", name: "iPhone 17", kind: "ios" },
      { id: "win:7", name: "Notes", kind: "window", app: "Notes" },
    ]);
    const phone = await h.open("SIM-1");
    expect(phone.target.kind).toBe("ios");
    expect(typeof phone.startRecording).toBe("function");
    expect(await h.open("win:7")).toBe(windowSession);
    await expect(h.open("win:404")).rejects.toThrow(/gone/);
    await expect(h.open("SIM-2")).rejects.toThrow(/isn't running/);
  });
});
