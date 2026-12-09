import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Play's sidebar shows a captain as Thinking or Idle from `play_state`, which
 * only goes out when something announces a Play change. A captain's turn
 * starting or ending announced nothing, so a prompted captain sat at Idle.
 *
 * The run state lives in the daemon's per-session closure with no seam to
 * inject, so this checks the run-state callback itself announces the flip.
 */
const SIDECAR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "app-sidecar.ts");

/** The run-state callback handed to `new RunLifecycle(`, up to its first `},`. */
async function runStateCallback(): Promise<string> {
  const source = await fs.readFile(SIDECAR, "utf8");
  const start = source.indexOf("new RunLifecycle(");
  expect(start, "RunLifecycle not found").toBeGreaterThan(-1);
  const end = source.indexOf("\n    },", start);
  return source.slice(start, end);
}

describe("a Play session's run state", () => {
  it("announces play_state when a turn starts or ends", async () => {
    const callback = await runStateCallback();
    expect(callback).toMatch(/isPlaySession && running !== wasRunning\) deps\.onPlayChange\(\)/);
    // The flip is measured against the state before this update.
    expect(callback.indexOf("const wasRunning = running")).toBeLessThan(
      callback.indexOf('running = runState !== "idle"'),
    );
  });
});
