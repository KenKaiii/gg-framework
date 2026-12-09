/**
 * The background-command ledger: what the desktop app reads to stop commands
 * whose owner was killed before it could stop them.
 */
import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { BG_LEDGER_DIR, ProcessManager } from "./process-manager.js";

const managers: ProcessManager[] = [];
const tempDirs: string[] = [];

async function manager(): Promise<{ pm: ProcessManager; ledgerDir: string }> {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "gg-process-ledger-"));
  tempDirs.push(directory);
  const pm = new ProcessManager({ bgDir: directory });
  managers.push(pm);
  return { pm, ledgerDir: path.join(directory, BG_LEDGER_DIR) };
}

interface Ledger {
  owner: number;
  processes: { pid: number; startedAt: number }[];
}

async function ledgers(dir: string): Promise<Ledger[]> {
  const names = await fs.readdir(dir).catch(() => [] as string[]);
  return Promise.all(
    names
      .filter((name) => name.endsWith(".json"))
      .map(async (name) => JSON.parse(await fs.readFile(path.join(dir, name), "utf8")) as Ledger),
  );
}

afterEach(async () => {
  for (const instance of managers.splice(0)) instance.shutdownAll();
  await Promise.all(
    tempDirs.splice(0).map((directory) => fs.rm(directory, { recursive: true, force: true })),
  );
});

describe("ProcessManager background ledger", () => {
  it("lists a running command under this process's pid", async () => {
    const { pm, ledgerDir } = await manager();
    const before = Date.now();
    const first = await pm.start("sleep 30", process.cwd());
    const second = await pm.start("sleep 30", process.cwd());

    const [ledger, ...others] = await ledgers(ledgerDir);
    expect(others).toEqual([]);
    expect(ledger?.owner).toBe(process.pid);
    expect(ledger?.processes.map((p) => p.pid).sort()).toEqual([first.pid, second.pid].sort());
    for (const entry of ledger?.processes ?? []) {
      expect(entry.startedAt).toBeGreaterThanOrEqual(before);
      expect(entry.startedAt).toBeLessThanOrEqual(Date.now());
    }
  });

  it("drops a command when it exits, and the file with the last one", async () => {
    const { pm, ledgerDir } = await manager();
    const quick = await pm.start("exit 0", process.cwd());
    const slow = await pm.start("sleep 30", process.cwd());
    expect(await pm.waitForExitOrWake(quick.id, 20_000)).toBe("exited");

    expect((await ledgers(ledgerDir))[0]?.processes.map((p) => p.pid)).toEqual([slow.pid]);

    await pm.stop(slow.id);
    expect(await ledgers(ledgerDir)).toEqual([]);
  });

  it("is cleared when the owner stops everything on a clean exit", async () => {
    const { pm, ledgerDir } = await manager();
    await pm.start("sleep 30", process.cwd());
    expect(await ledgers(ledgerDir)).toHaveLength(1);

    pm.shutdownAll();
    expect(await ledgers(ledgerDir)).toEqual([]);
  });

  it("keeps each manager's commands in its own file", async () => {
    const { pm, ledgerDir } = await manager();
    const peer = new ProcessManager({ bgDir: path.dirname(ledgerDir) });
    managers.push(peer);
    const mine = await pm.start("sleep 30", process.cwd());
    const theirs = await peer.start("sleep 30", process.cwd());

    const all = await ledgers(ledgerDir);
    expect(all).toHaveLength(2);
    expect(all.flatMap((l) => l.processes.map((p) => p.pid)).sort()).toEqual(
      [mine.pid, theirs.pid].sort(),
    );

    pm.shutdownAll();
    expect((await ledgers(ledgerDir)).flatMap((l) => l.processes.map((p) => p.pid))).toEqual([
      theirs.pid,
    ]);
  });
});
