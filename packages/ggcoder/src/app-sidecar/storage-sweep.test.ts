import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createGoal, goalsRoot } from "@kenkaiiii/gg-engine/internal/core/goals-store.js";
import { SessionManager } from "@kenkaiiii/gg-engine/internal/core/session-manager.js";
import { sweepStorage, sweepStorageDaily } from "./storage-sweep.js";

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function layout() {
  const agentDir = await fs.mkdtemp(path.join(os.tmpdir(), "gg-sweep-"));
  dirs.push(agentDir);
  return {
    agentDir,
    sessionsDir: path.join(agentDir, "sessions"),
    subagentSessionsDir: path.join(agentDir, "subagent-sessions"),
    subagentsDir: path.join(agentDir, "subagents"),
    sessionRetentionDays: 30,
  };
}

async function aged(root: string, cwd: string, days: number): Promise<string> {
  const created = await new SessionManager(root).create(cwd, "anthropic", "test-model");
  const past = new Date(Date.now() - days * 86_400_000);
  await fs.utimes(created.path, past, past);
  return created.path;
}

const exists = (p: string): Promise<boolean> =>
  fs.stat(p).then(
    () => true,
    () => false,
  );

describe("sweepStorage", () => {
  it("trashes old conversations in every store and keeps a live goal's", async () => {
    const opts = await layout();
    const created = await createGoal(
      goalsRoot(opts.agentDir),
      { name: "Ship it", goal: "Ship it" },
      new Date(),
    );
    if (!created.ok) throw new Error(created.error);
    const goalChat = await aged(opts.sessionsDir, created.value.dir, 90);
    const code = await aged(opts.sessionsDir, "/proj/a", 45);
    const fresh = await aged(opts.sessionsDir, "/proj/a", 2);
    const chat = await aged(path.join(opts.agentDir, "chat-sessions", "gg-chat"), "/chat", 45);
    const child = await aged(opts.subagentSessionsDir, "/proj/a", 45);

    const report = await sweepStorage(opts);

    expect(await exists(code)).toBe(false);
    expect(await exists(chat)).toBe(false);
    expect(await exists(child)).toBe(false);
    expect(await exists(fresh)).toBe(true);
    expect(await exists(goalChat)).toBe(true);
    expect(report.trashedFiles).toBe(3);
    const [day] = await fs.readdir(path.join(opts.agentDir, "trash"));
    const trashed = path.join(opts.agentDir, "trash", day!);
    expect(await exists(path.join(trashed, path.relative(opts.agentDir, code)))).toBe(true);
    expect(await exists(path.join(trashed, path.relative(opts.agentDir, chat)))).toBe(true);
  });

  it("runs at most once a day", async () => {
    const opts = await layout();
    const now = Date.now();
    expect(await sweepStorageDaily({ ...opts, now })).not.toBeNull();
    expect(await sweepStorageDaily({ ...opts, now: now + 3_600_000 })).toBeNull();
    expect(await sweepStorageDaily({ ...opts, now: now + 25 * 3_600_000 })).not.toBeNull();
  });
});
