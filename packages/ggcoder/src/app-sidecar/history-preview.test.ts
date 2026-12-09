import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { SessionManager } from "@kenkaiiii/gg-engine/internal/core/session-manager.js";
import { buildHistory } from "./history-routes.js";
import { readHistorySource } from "./history-preview.js";

const dirs: string[] = [];
afterEach(async () => {
  for (const dir of dirs.splice(0)) await fs.rm(dir, { recursive: true, force: true });
});

async function savedSession(): Promise<{ sessionsDir: string; cwd: string; file: string }> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "gg-preview-"));
  dirs.push(root);
  const sessionsDir = path.join(root, "sessions");
  const cwd = path.join(root, "project");
  const manager = new SessionManager(sessionsDir);
  const session = await manager.create(cwd, "anthropic", "claude-sonnet-5");
  let parentId: string | null = null;
  for (const [i, message] of [
    { role: "user", content: "what's in here?" },
    { role: "assistant", content: [{ type: "text", text: "A small project." }] },
  ].entries()) {
    const id = `00000000-0000-0000-0000-00000000000${i}`;
    await manager.appendEntry(session.path, {
      type: "message",
      id,
      parentId,
      timestamp: new Date().toISOString(),
      message,
    } as never);
    parentId = id;
  }
  return { sessionsDir, cwd, file: session.path };
}

describe("readHistorySource", () => {
  it("rebuilds a saved session's transcript without starting it", async () => {
    const { sessionsDir, cwd, file } = await savedSession();
    const source = await readHistorySource(file, cwd, sessionsDir);
    expect(source).not.toBeNull();
    const rows = await buildHistory(source!);
    expect(rows.map((r) => [r.role, r.text])).toEqual([
      ["user", "what's in here?"],
      ["assistant", "A small project."],
    ]);
  });

  it("reads from the daemon's open session when it has one", async () => {
    const { sessionsDir, cwd, file } = await savedSession();
    const live = { getMessages: () => [] } as never;
    expect(await readHistorySource(file, cwd, sessionsDir, () => live)).toBe(live);
  });

  // Opening such a session records the row; the preview shows it from the
  // start, or it popped in under the reader once the open finished.
  it("shows the row an unfinished run will get when the session opens", async () => {
    const { sessionsDir, cwd, file } = await savedSession();
    const manager = new SessionManager(sessionsDir);
    const run = { version: 1, startedAt: new Date().toISOString(), afterMessageCount: 1 } as const;
    await manager.appendRunStarted(file, { ...run, generation: 1 });
    await manager.appendRunFinished(file, { version: 1, generation: 1, outcome: "completed" });
    await manager.appendRunStarted(file, { ...run, generation: 2 });
    const rows = await buildHistory((await readHistorySource(file, cwd, sessionsDir))!);
    expect(rows.map((r) => r.error?.headline ?? r.text)).toEqual([
      "what's in here?",
      "A small project.",
      "A run was interrupted",
    ]);
  });

  it("leaves a run another live process is working on alone", async () => {
    const { sessionsDir, cwd, file } = await savedSession();
    const manager = new SessionManager(sessionsDir);
    await manager.appendRunStarted(file, {
      version: 1,
      generation: 1,
      startedAt: new Date().toISOString(),
      afterMessageCount: 1,
      pid: process.ppid,
    });
    const rows = await buildHistory((await readHistorySource(file, cwd, sessionsDir))!);
    expect(rows.some((r) => r.error)).toBe(false);
  });

  it("leaves an archived conversation to a real open", async () => {
    const { sessionsDir, cwd, file } = await savedSession();
    await fs.writeFile(file, '{"type":"gg_session_redirect","target":"x.jsonl.gz"}\n');
    expect(await readHistorySource(file, cwd, sessionsDir)).toBeNull();
  });
});
