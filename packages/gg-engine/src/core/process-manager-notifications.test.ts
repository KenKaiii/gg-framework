/**
 * A long background build must report itself. These tests drive real processes
 * (the watcher works off the on-disk log, so a fake would prove nothing) and
 * assert the two invariants that keep it cheap: bounded injected bytes, and no
 * timer outliving its process.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { ProcessManager } from "./process-manager.js";
import { isUnresolvedProcess } from "./process-gate.js";
import {
  AgentNotificationQueue,
  NOTIFICATION_MAX_CHARS,
  type AgentNotification,
} from "./agent-notifications.js";

const managers: ProcessManager[] = [];
const tempDirs: string[] = [];

/** Mirrors WATCH_MAX_REPORTS in process-manager.ts (module-private). */
const WATCH_MAX_REPORTS_EXPECTED = 3;

/**
 * Every manager here gets its own log directory. `start()` writes AND prunes
 * inside `bgDir`, so an un-overridden instance would sweep the developer's real
 * `~/.gg/bg` history when the suite runs.
 */
async function bgDir(): Promise<string> {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "gg-process-bg-"));
  tempDirs.push(directory);
  return directory;
}

async function manager(
  notifications: AgentNotificationQueue,
  watchIntervalMs?: number,
): Promise<ProcessManager> {
  const instance = new ProcessManager({ notifications, bgDir: await bgDir(), watchIntervalMs });
  managers.push(instance);
  return instance;
}

/**
 * Wait for the progress watcher to retire, draining reports as they land.
 *
 * The watcher disposes itself the instant the report budget is spent, so
 * retirement IS the end state under test — waiting for it needs no assumption
 * about how long three reports take. The timeout is a stuck-test backstop, not
 * the thing being measured: an assertion that depends on a wall-clock budget
 * fails whenever the machine is busy, which is exactly how this test used to
 * break under `pnpm test` while passing on its own.
 */
async function drainUntilWatcherRetires(
  instance: ProcessManager,
  queue: AgentNotificationQueue,
  timeoutMs = 60_000,
): Promise<number> {
  const deadline = Date.now() + timeoutMs;
  let progressCount = 0;
  while (instance.activeWatchers().length > 0) {
    if (Date.now() >= deadline) throw new Error("watcher never retired");
    await new Promise((resolve) => setTimeout(resolve, 20));
    progressCount += queue.drain().filter((entry) => !entry.terminal).length;
  }
  return progressCount + queue.drain().filter((entry) => !entry.terminal).length;
}

async function tempDir(): Promise<string> {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "gg-process-notify-"));
  tempDirs.push(directory);
  return directory;
}

/** Poll the queue until a notification matching `predicate` is drained. */
async function waitForNotification(
  queue: AgentNotificationQueue,
  predicate: (entry: AgentNotification) => boolean,
  timeoutMs = 20_000,
): Promise<AgentNotification> {
  const deadline = Date.now() + timeoutMs;
  const seen: AgentNotification[] = [];
  while (Date.now() < deadline) {
    for (const entry of queue.drain()) {
      seen.push(entry);
      if (predicate(entry)) return entry;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Timed out. Saw: ${JSON.stringify(seen)}`);
}

afterEach(async () => {
  for (const instance of managers.splice(0)) instance.shutdownAll();
  await Promise.all(
    tempDirs
      .splice(0)
      .map((directory) =>
        fs.rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }),
      ),
  );
});

describe("ProcessManager progress notifications", () => {
  it("counts only successful empty reads and keeps a later silent failure urgent", async () => {
    const queue = new AgentNotificationQueue();
    const pm = await manager(queue);
    const { id } = await pm.start("read -r signal; exit 8", await tempDir());
    const [proc] = pm.list();
    const file = proc.logFile;
    proc.logFile += ".missing";
    expect((await pm.readOutput(id)).output).toContain("failed to read");
    expect(isUnresolvedProcess(proc, 0)).toBe(true);
    proc.logFile = file;
    expect(await pm.readOutput(id)).toMatchObject({ output: "", isRunning: true, exitCode: null });
    expect(isUnresolvedProcess(proc, 0)).toBe(false);
    await pm.sendInput(id, "finish");
    await vi.waitFor(() => expect(queue.hasUrgent()).toBe(true), { timeout: 10000 });
    expect(isUnresolvedProcess(proc, 0)).toBe(true);
    expect(await pm.readOutput(id)).toMatchObject({ output: "", exitCode: 8 });
    expect(isUnresolvedProcess(proc, 0)).toBe(false);
    expect(queue.drain()).toEqual([]);
  });

  it("drops read progress, then shows just the unread tail and the exit for a long command", async () => {
    const queue = new AgentNotificationQueue();
    const pm = await manager(queue, 30);
    const command = "echo first; read -r signal; echo last; exit 7 # " + "x".repeat(1500);
    const { id } = await pm.start(command, await tempDir());
    await vi.waitFor(() => expect(queue.size).toBe(1), { timeout: 10000 });
    expect((await pm.readOutput(id)).output).toContain("first");
    expect(queue.drain()).toEqual([]);
    await pm.sendInput(id, "finish");
    const exit = await waitForNotification(queue, (e) => e.terminal);
    expect(exit).toMatchObject({ urgent: true, id });
    expect(exit.text).toContain("exited with code 7");
    expect(exit.text).toContain("Last output: last");
    expect(exit.text).toContain(`task_output id="${id}"`);
    expect((await pm.readOutput(id, true)).output).toMatch(/first\s+last/);
    expect(pm.list()[0].command).toBe(command);
  });

  it("a running read that finishes after close cannot acknowledge the failed exit", async () => {
    const queue = new AgentNotificationQueue();
    const pm = await manager(queue);
    const { id, logFile } = await pm.start("echo ready; read -r signal; exit 6", await tempDir());
    await vi.waitFor(async () => expect((await fs.stat(logFile)).size).toBeGreaterThan(0), {
      timeout: 10000,
    });
    const stat = await fs.stat(logFile);
    const spy = vi.spyOn(fs, "stat").mockImplementationOnce(async () => {
      await pm.sendInput(id, "finish");
      await vi.waitFor(() => expect(queue.hasUrgent()).toBe(true), { timeout: 10000 });
      return stat;
    });
    try {
      expect((await pm.readOutput(id)).output).toContain("ready");
    } finally {
      spy.mockRestore();
    }
    expect(queue.hasUrgent()).toBe(true);
    expect(isUnresolvedProcess(pm.list()[0], 0)).toBe(true);
    expect(await pm.readOutput(id)).toMatchObject({ exitCode: 6, output: "" });
    expect(queue.size).toBe(0);
  });

  it("pushes a terminal exit checkpoint without any task_output call", async () => {
    const queue = new AgentNotificationQueue();
    const instance = await manager(queue);
    const cwd = await tempDir();

    const started = await instance.start("echo hello-from-build; exit 3", cwd);
    const exit = await waitForNotification(queue, (entry) => entry.terminal);

    expect(exit.kind).toBe("process");
    expect(exit.id).toBe(started.id);
    expect(exit.text).toContain("exited with code 3");
    expect(exit.text).toContain("hello-from-build");
    expect(exit.text).toContain("task_output");
    expect(exit.text.length).toBeLessThanOrEqual(NOTIFICATION_MAX_CHARS);
  }, 30_000);

  it("surfaces progress on a long-running process before it exits", async () => {
    const queue = new AgentNotificationQueue();
    // 500ms base cadence: same watcher, a tenth of the wait. The production 5s
    // first tick is pinned by "still reports a short build promptly" below.
    const instance = await manager(queue, 500);
    const cwd = await tempDir();

    // Logs steadily for ~6s: long enough for several 500ms checkpoint ticks.
    const started = await instance.start(
      `for i in $(seq 1 30); do echo "step-$i"; sleep 0.2; done`,
      cwd,
    );
    const progress = await waitForNotification(queue, (entry) => !entry.terminal);

    expect(progress.id).toBe(started.id);
    expect(progress.text).toContain("still running");
    expect(progress.text).toContain("step-");
    expect(progress.text.length).toBeLessThanOrEqual(NOTIFICATION_MAX_CHARS);
    // Proven without a single task_output call.
    await instance.stop(started.id);
  }, 40_000);

  it("bounds the digest of a process that floods its log", async () => {
    const queue = new AgentNotificationQueue();
    const instance = await manager(queue);
    const cwd = await tempDir();

    await instance.start(`for i in $(seq 1 2000); do echo "line-$i padding padding"; done`, cwd);
    const exit = await waitForNotification(queue, (entry) => entry.terminal);

    expect(exit.text.length).toBeLessThanOrEqual(NOTIFICATION_MAX_CHARS);
    // Digest is the TAIL, so the newest lines survive.
    expect(exit.text).toContain("line-2000");
  }, 30_000);

  it("leaves no watcher timer alive after a process exits", async () => {
    const queue = new AgentNotificationQueue();
    const instance = await manager(queue);
    const cwd = await tempDir();

    const started = await instance.start("true", cwd);
    expect(instance.activeWatchers()).toContain(started.id);

    await waitForNotification(queue, (entry) => entry.terminal);
    expect(instance.activeWatchers()).toEqual([]);
  }, 30_000);

  it("disposes the watcher when a running process is stopped", async () => {
    const queue = new AgentNotificationQueue();
    const instance = await manager(queue);
    const cwd = await tempDir();

    const started = await instance.start("sleep 30", cwd);
    expect(instance.activeWatchers()).toContain(started.id);

    await instance.readOutput(started.id);
    await instance.stop(started.id);
    const exit = await waitForNotification(queue, (entry) => entry.terminal);
    expect(exit.urgent).toBe(false);
    expect(isUnresolvedProcess(instance.list()[0], 0)).toBe(false);
    expect(instance.activeWatchers()).toEqual([]);
  }, 30_000);

  it("backs off repeated progress checkpoints on a long-lived chatty process", async () => {
    const queue = new AgentNotificationQueue();
    const BASE_MS = 500;
    const instance = await manager(queue, BASE_MS);
    const cwd = await tempDir();

    // A dev server: logs continuously and never exits on its own. At a flat
    // interval this produced a fresh checkpoint for essentially every loop step
    // — the measured ~2k tokens per minute of overlap that prompted the backoff.
    const started = await instance.start(
      `for i in $(seq 1 400); do echo "[electron] compiled ok $i"; sleep 0.1; done`,
      cwd,
    );

    // Record when each of the first two checkpoints lands.
    const arrivals: number[] = [];
    const deadline = Date.now() + 20_000;
    while (arrivals.length < 2) {
      if (Date.now() >= deadline) throw new Error(`only ${arrivals.length} checkpoint(s) arrived`);
      await new Promise((resolve) => setTimeout(resolve, 25));
      for (const entry of queue.drain()) if (!entry.terminal) arrivals.push(Date.now());
    }
    await instance.stop(started.id);

    // A report doubles the next delay, so the second checkpoint is scheduled a
    // full 2×BASE after the first; a timer never fires early, so the gap can only
    // be longer under load. A flat cadence would put them BASE apart.
    const [first = 0, second = 0] = arrivals;
    expect(second - first).toBeGreaterThanOrEqual(2 * BASE_MS - 100);
  }, 60_000);

  it("still reports a short build promptly, before any backoff matters", async () => {
    const queue = new AgentNotificationQueue();
    const instance = await manager(queue);
    const cwd = await tempDir();

    const started = await instance.start(
      `for i in $(seq 1 12); do echo "step-$i"; sleep 1; done`,
      cwd,
    );
    // The FIRST checkpoint must still arrive on the original 5s tick — backoff
    // must not cost a short build its near-real-time reporting.
    const first = await waitForNotification(queue, (entry) => !entry.terminal, 9_000);
    expect(first.text).toContain("still running");
    await instance.stop(started.id);
  }, 40_000);

  it("stays responsive after an idle stretch instead of drifting to the cap", async () => {
    const queue = new AgentNotificationQueue();
    // 500ms base cadence: the production 5s timings below, scaled by 1/10.
    const instance = await manager(queue, 500);
    const cwd = await tempDir();

    // A dev server that boots, idles, then fails a recompile and KEEPS RUNNING
    // (so the progress watcher, not the exit checkpoint, has to carry the news).
    //
    // Driven from a script file on purpose: every notification embeds
    // `proc.command`, so a marker written inline would also appear in the boot
    // checkpoint's text and match there — which silently made an earlier
    // version of this test assert nothing.
    const IDLE_MS = 4_000;
    const script = path.join(cwd, "server.sh");
    await fs.writeFile(
      script,
      `#!/bin/sh\necho booted\nsleep ${IDLE_MS / 1000}\necho LATE_RECOMPILE_FAILURE\nsleep 120\n`,
      { mode: 0o755 },
    );

    const spawnedAt = Date.now();
    const started = await instance.start("sh server.sh", cwd);

    // Consume the boot checkpoint (this one legitimately backs off to 1s).
    const boot = await waitForNotification(queue, (entry) => !entry.terminal);
    expect(boot.text).not.toContain("LATE_RECOMPILE_FAILURE");

    await waitForNotification(
      queue,
      (entry) => entry.text.includes("LATE_RECOMPILE_FAILURE"),
      30_000,
    );
    // The failure line is written IDLE_MS after spawn; everything past that is
    // watcher latency.
    const latencyMs = Date.now() - (spawnedAt + IDLE_MS);

    // Backing off on SILENT ticks would have grown the interval through the
    // idle window (0.5→1→2→4s…, ticks at 0.5/1.5/3.5/7.5s), making this land
    // ~3.5s late. Damping only actual reports keeps the interval at 1s, so it
    // lands within one tick.
    expect(latencyMs).toBeLessThan(2_500);
    await instance.stop(started.id);
  }, 60_000);

  it("stops pushing progress entirely once the report budget is spent", async () => {
    const queue = new AgentNotificationQueue();
    // 200ms base cadence: reports land at ~0.2s/0.6s/1.4s instead of
    // ~5s/15s/35s. Same code path, same budget, no dependence on how fast the
    // machine drains three real reports.
    const instance = await manager(queue, 200);
    const cwd = await tempDir();

    // A dev server: logs continuously, never exits. Without a budget this kept
    // producing checkpoints for the life of the process — the unbounded tail
    // Anthropic removed from Claude Code (task_progress /
    // background_task_status are now LEGACY_ATTACHMENT_TYPES, dropped before
    // the model sees them).
    const started = await instance.start(
      `for i in $(seq 1 12); do echo "[electron] compiled ok $i"; sleep 0.2; done; read -r signal; echo SERVER_READY; sleep 60`,
      cwd,
      undefined,
      { pattern: /SERVER_READY/ },
    );

    // Assert the structural end state: the watcher RETIRES, so no further tick
    // can exist to fire. That is stronger than any wait, and unlike a fixed
    // deadline it cannot report "2 of 3" merely because the CPU was busy.
    const progressCount = await drainUntilWatcherRetires(instance, queue);

    expect(progressCount).toBe(WATCH_MAX_REPORTS_EXPECTED);
    // Process is still very much alive — this is retirement, not exit.
    expect((await instance.readOutput(started.id)).isRunning).toBe(true);
    expect(instance.activeWatchers()).toEqual([]);
    // A slow startup must still release task_output after generic progress retires.
    expect(instance.activeWakeWatchers()).toContain(started.id);
    await instance.sendInput(started.id, "ready");
    expect(await instance.waitForExitOrWake(started.id, 15_000)).toBe("pattern");
    await instance.stop(started.id);
  }, 120_000);

  it("still reports the exit after the progress budget is spent", async () => {
    const queue = new AgentNotificationQueue();
    // 200ms base cadence: the budget is spent by ~1.4s instead of ~35s.
    const instance = await manager(queue, 200);
    const cwd = await tempDir();

    // Chatty enough to burn the budget, then exits non-zero. "It finished, and
    // how" is the one fact the agent cannot get without polling — retiring the
    // progress watcher must never cost it.
    const started = await instance.start(
      `for i in $(seq 1 30); do echo "line-$i"; sleep 0.2; done; echo BUILD_FAILED; exit 7`,
      cwd,
    );

    // Every progress report arrived, and the watcher retired, before the exit.
    expect(await drainUntilWatcherRetires(instance, queue)).toBe(WATCH_MAX_REPORTS_EXPECTED);
    expect((await instance.readOutput(started.id)).isRunning).toBe(true);

    const exit = await waitForNotification(queue, (entry) => entry.terminal, 30_000);
    expect(exit.id).toBe(started.id);
    expect(exit.text).toContain("exited with code 7");
    expect(exit.text).toContain("BUILD_FAILED");
  }, 120_000);

  it("stays silent when no notification queue is wired", async () => {
    const instance = new ProcessManager({ bgDir: await bgDir() });
    managers.push(instance);
    const cwd = await tempDir();

    const started = await instance.start("echo quiet", cwd);
    expect(instance.activeWatchers()).toEqual([]);
    // The pull path still works exactly as before.
    await new Promise((resolve) => setTimeout(resolve, 300));
    const read = await instance.readOutput(started.id);
    expect(read.output).toContain("quiet");
  }, 30_000);
});
