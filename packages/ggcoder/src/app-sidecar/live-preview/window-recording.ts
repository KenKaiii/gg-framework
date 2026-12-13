import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { release } from "node:os";
import { fileURLToPath } from "node:url";
import type { NativeRecording } from "@kenkaiiii/gg-engine/internal/tools/device.js";

// The installed app includes a signed helper. Only a source checkout runs Swift directly.
export async function startWindowRecording(
  id: string,
  pid: number,
  path: string,
): Promise<NativeRecording | undefined> {
  if (process.platform !== "darwin" || parseInt(release(), 10) < 24) return undefined;
  const bundled = fileURLToPath(new URL("./record-window", import.meta.url));
  const source = fileURLToPath(new URL("../../../assets/record-window.swift", import.meta.url));
  const args = [id, String(pid), path];
  if (existsSync(bundled)) return record(bundled, args, path);
  if (import.meta.url.endsWith("/app-sidecar.mjs") || !existsSync(source)) return undefined;
  return record("/usr/bin/swift", [source, ...args], path);
}

function record(
  command: string,
  args: string[],
  path: string,
): Promise<NativeRecording | undefined> {
  const child = spawn(command, args, { stdio: ["pipe", "pipe", "ignore"] });
  const exited = new Promise<boolean>((resolve) => {
    child.once("error", () => resolve(false));
    child.once("close", (code) => resolve(code === 0));
  });
  return new Promise((resolve) => {
    const startup = setTimeout(() => child.kill("SIGKILL"), 15_000);
    void exited.then(() => {
      clearTimeout(startup);
      resolve(undefined);
    });
    child.stdout.once("data", () => {
      clearTimeout(startup);
      resolve({
        async stop() {
          child.stdin.end();
          const timeout = setTimeout(() => child.kill("SIGKILL"), 10_000);
          const ok = await exited;
          clearTimeout(timeout);
          if (!ok) throw new Error("macOS could not finish the window recording.");
          return { path };
        },
      });
    });
  });
}
