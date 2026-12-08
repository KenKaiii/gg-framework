// The `device` tool's handler: booted phones through the live preview's DeviceDriver
// (with native H.264 recording via simctl or adb) and desktop windows via windows.ts.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import type {
  DeviceHandler,
  DeviceSession,
  DeviceTarget,
  NativeRecording,
} from "@kenkaiiii/gg-engine/internal/tools/device.js";
import {
  createDriver,
  detectTools,
  listDevices,
  runTool,
  type Device,
  type DeviceDriver,
  type DeviceTools,
  type Runner,
} from "./devices.js";
import { createWindowDriver, listWindows, windowTarget, type DesktopWindow } from "./windows.js";

/** The slice of a ChildProcess recording needs; tests pass a fake. */
export interface RecorderProcess {
  stderr: { on(event: "data", fn: (d: Buffer) => void): unknown } | null;
  kill(signal?: NodeJS.Signals): boolean;
  once(event: "exit", fn: (code: number | null) => void): unknown;
  once(event: "error", fn: (err: Error) => void): unknown;
}
export type Spawner = (cmd: string, args: readonly string[]) => RecorderProcess;

const spawnRecorder: Spawner = (cmd, args) =>
  spawn(cmd, [...args], { stdio: ["ignore", "ignore", "pipe"], windowsHide: true });

const MAX_WINDOWS = 30;
const ANDROID_REMOTE = "/sdcard/gg-recording.mp4";

function exited(child: RecorderProcess, ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      resolve();
    }, ms);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

/** `xcrun simctl io <id> recordVideo`: H.264 because Chromium can't decode HEVC (the default). */
export function startSimRecording(
  id: string,
  file: string,
  spawner: Spawner = spawnRecorder,
  readyMs = 10_000,
): Promise<NativeRecording> {
  return new Promise((resolve, reject) => {
    const child = spawner("xcrun", [
      "simctl",
      "io",
      id,
      "recordVideo",
      "--codec=h264",
      "--force",
      file,
    ]);
    let log = "";
    let settled = false;
    const done = new Promise<void>((r) => child.once("exit", () => r()));
    const ready = (): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        stop: async () => {
          // SIGINT lets simctl finish writing the file.
          child.kill("SIGINT");
          await Promise.race([done, exited(child, 15_000)]);
          if (!existsSync(file))
            throw new Error(`The simulator recording wasn't saved. ${log.trim()}`);
          return { path: file };
        },
      });
    };
    const timer = setTimeout(ready, readyMs);
    child.stderr?.on("data", (d: Buffer) => {
      log = (log + d.toString("utf8")).slice(-2000);
      if (/Recording started/i.test(log)) ready();
    });
    child.once("error", (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    });
    child.once("exit", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error(`simctl recordVideo exited (${code}): ${log.trim()}`));
    });
  });
}

/** `adb shell screenrecord` (Android caps one clip at 3 minutes), pulled back on stop. */
export async function startAdbRecording(
  adb: string,
  id: string,
  file: string,
  run: Runner = runTool,
  spawner: Spawner = spawnRecorder,
  warmupMs = 800,
): Promise<NativeRecording> {
  const child = spawner(adb, [
    "-s",
    id,
    "shell",
    "screenrecord",
    "--bit-rate",
    "6000000",
    ANDROID_REMOTE,
  ]);
  const done = new Promise<void>((r) => child.once("exit", () => r()));
  child.once("error", () => {});
  await new Promise((r) => setTimeout(r, warmupMs));
  return {
    stop: async () => {
      // Interrupting screenrecord on the device finalises the mp4; killing adb would not.
      await run(adb, ["-s", id, "shell", "pkill", "-INT", "screenrecord"]).catch(() => {});
      await Promise.race([done, exited(child, 10_000)]);
      await new Promise((r) => setTimeout(r, 500));
      await run(adb, ["-s", id, "pull", ANDROID_REMOTE, file], { timeoutMs: 60_000 });
      await run(adb, ["-s", id, "shell", "rm", "-f", ANDROID_REMOTE]).catch(() => {});
      return { path: file };
    },
  };
}

export interface DeviceHandlerDeps {
  detect?: () => Promise<DeviceTools>;
  list?: (tools: DeviceTools) => Promise<Device[]>;
  driver?: (device: Device, tools: DeviceTools) => DeviceDriver;
  windows?: () => Promise<DesktopWindow[]>;
  windowDriver?: (w: DesktopWindow) => DeviceSession;
  run?: Runner;
  spawner?: Spawner;
}

function phoneSession(
  driver: DeviceDriver,
  tools: DeviceTools,
  deps: DeviceHandlerDeps,
): DeviceSession {
  const { device } = driver;
  const startRecording =
    device.platform === "ios"
      ? (file: string) => startSimRecording(device.id, file, deps.spawner)
      : tools.adb
        ? (file: string) => startAdbRecording(tools.adb!, device.id, file, deps.run, deps.spawner)
        : undefined;
  return {
    target: { id: device.id, name: device.name, kind: device.platform },
    canInput: driver.canInput,
    canInspect: driver.canInspect,
    screenshot: driver.screenshot,
    elements: driver.elements,
    tap: driver.tap,
    swipe: driver.swipe,
    type: driver.type,
    key: driver.key,
    ...(startRecording ? { startRecording } : {}),
  };
}

export function createDeviceHandler(deps: DeviceHandlerDeps = {}): DeviceHandler {
  let tools: Promise<DeviceTools> | undefined;
  const getTools = (): Promise<DeviceTools> => {
    tools ??= (deps.detect ?? (() => detectTools()))();
    tools.catch(() => (tools = undefined));
    return tools;
  };
  const phones = async (): Promise<Device[]> =>
    (deps.list ?? ((t) => listDevices(t)))(await getTools()).catch(() => []);
  const windows = async (): Promise<DesktopWindow[]> =>
    (await (deps.windows ?? (() => listWindows(deps.run)))().catch(() => [])).slice(0, MAX_WINDOWS);

  return {
    async list(): Promise<DeviceTarget[]> {
      const [p, w] = await Promise.all([phones(), windows()]);
      return [
        ...p.map((d) => ({ id: d.id, name: d.name, kind: d.platform })),
        ...w.map(windowTarget),
      ];
    },
    async open(id) {
      if (id.startsWith("win:")) {
        const w = (await windows()).find((x) => `win:${x.id}` === id);
        if (!w) throw new Error("That window is gone. Call devices() again.");
        return (deps.windowDriver ?? ((x) => createWindowDriver(x, { run: deps.run })))(w);
      }
      const device = (await phones()).find((d) => d.id === id);
      if (!device)
        throw new Error("That simulator or emulator isn't running. Call devices() again.");
      const t = await getTools();
      const driver = (deps.driver ?? createDriver)(device, t);
      return phoneSession(driver, t, deps);
    },
  };
}
