import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  SessionManager,
  labelEntry,
  type MessageEntry,
  type CustomEntry,
} from "@kenkaiiii/gg-engine/internal/core/session-manager.js";
import { buildHistory, buildHistoryPage } from "./history-routes.js";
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
  const session = await manager.create(cwd, "anthropic", "claude-sonnet-5-6");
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
  it("exposes only explicit renames before the session has started", async () => {
    const { sessionsDir, cwd, file } = await savedSession();
    const before = await readHistorySource(file, cwd, sessionsDir);
    expect(before?.getSessionLabel?.()).toBeUndefined();
    await new SessionManager(sessionsDir).appendEntry(file, labelEntry("Login audit"));
    const renamed = await readHistorySource(file, cwd, sessionsDir);
    expect(renamed?.getSessionLabel?.()).toBe("Login audit");
  });

  it("rebuilds a saved session's transcript without starting it", async () => {
    const { sessionsDir, cwd, file } = await savedSession();
    const source = await readHistorySource(file, cwd, sessionsDir);
    expect(source).not.toBeNull();
    expect(source?.readout).toMatchObject({
      provider: "anthropic",
      model: "claude-sonnet-5-6",
      supportedThinkingLevels: expect.arrayContaining(["high"]),
    });
    expect(source?.readout?.contextWindow).toBeGreaterThan(0);
    expect(source?.readout?.contextTokens).toBeGreaterThan(0);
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

it("replays multiple compactions once from a stale path, preserving repeated follow-ups", async () => {
  const { sessionsDir, cwd, file } = await savedSession();
  const manager = new SessionManager(sessionsDir);
  const root = (await manager.load(file)).header;
  let parent = root;
  const copied: MessageEntry["message"] = {
    role: "assistant",
    content: [{ type: "text", text: "A small project." }],
  };
  const markers = [];
  for (const generation of [1, 2]) {
    const child = await manager.create(cwd, "anthropic", "claude-sonnet-5", {
      parentSessionId: parent.id,
      conversationId: root.id,
      generation,
      retainedMessageCount: 1,
    });
    parent = child.header;
    const add = (
      entry: Pick<MessageEntry, "type" | "message"> | Pick<CustomEntry, "type" | "kind" | "data">,
    ) =>
      manager.appendEntry(child.path, {
        id: crypto.randomUUID(),
        timestamp: new Date().toISOString(),
        parentId: null,
        ...entry,
      });
    await add({
      type: "message",
      message: { role: "user", content: "[Previous conversation summary] internal" },
    });
    await add({ type: "message", message: copied });
    markers.push({
      version: 1,
      kind: "compaction",
      afterMessageCount: 2,
      data: { originalCount: generation === 1 ? 3 : 5, newCount: 3 },
    });
    for (const data of markers) await add({ type: "custom", kind: "app_transcript_marker", data });
    await add({ type: "message", message: { role: "user", content: "Repeat?" } });
    await add({ type: "message", message: copied });
  }
  const source = (await readHistorySource(file, cwd, sessionsDir))!;
  const rows = await buildHistory(source);
  expect(rows.map((r) => (r.compacted ? r.compactionCounts?.originalCount : r.text))).toEqual([
    "what's in here?",
    "A small project.",
    3,
    "Repeat?",
    "A small project.",
    5,
    "Repeat?",
    "A small project.",
  ]);
  expect(JSON.stringify(rows)).not.toContain("internal");
  const recent = await buildHistoryPage(source, { limit: 1 });
  const middle = await buildHistoryPage(source, { limit: 1, before: recent.before });
  const oldest = await buildHistoryPage(source, { limit: 1, before: middle.before });
  expect([...oldest.history, ...middle.history, ...recent.history]).toEqual(rows);
  expect(source.getMessages()).toHaveLength(4);
});

it("keeps the retained messages when a parent is missing, without showing the internal summary", async () => {
  const { sessionsDir, cwd } = await savedSession();
  const manager = new SessionManager(sessionsDir);
  const missing = crypto.randomUUID();
  const child = await manager.create(cwd, "anthropic", "claude-sonnet-5", {
    conversationId: missing,
    parentSessionId: missing,
    generation: 1,
    retainedMessageCount: 1,
    preview: "Original title",
  });
  for (const content of ["[Previous conversation summary] internal", "Retained", "New"]) {
    await manager.appendEntry(child.path, {
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      parentId: null,
      type: "message",
      message: { role: "user", content },
    });
  }
  const rows = await buildHistory((await readHistorySource(child.path, cwd, sessionsDir))!);
  expect(rows.map((r) => (r.compacted ? "notice" : r.text))).toEqual(["notice", "Retained", "New"]);
  expect(JSON.stringify(rows)).not.toContain("internal");
});
