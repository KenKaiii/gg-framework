import fs, { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { render } from "ink";
import { expect, it, vi } from "vitest";
import type { Message } from "@kenkaiiii/gg-ai";
import { IMPLEMENT_PLAN_PROMPT } from "@kenkaiiii/gg-engine/internal/core/plan-handoff.js";
import { SessionManager } from "@kenkaiiii/gg-engine/internal/core/session-manager.js";
import { useFakeHome } from "@kenkaiiii/gg-engine/internal/test-support/fake-home.js";
import { restoreTerminalHistory } from "../../cli.js";
import { createSessionStats } from "../session-summary.js";
import { useSessionPersistence } from "./useSessionPersistence.js";

it("keeps one terminal conversation across compaction, plan approval and resume", async () => {
  const home = await mkdtemp(path.join(os.tmpdir(), "gg-terminal-session-"));
  const restoreHome = useFakeHome(home);
  const manager = new SessionManager(path.join(home, "sessions"));
  const cwd = path.join(home, "project");
  const original = await manager.create(cwd, "anthropic", "test");
  const sessionPathRef = { current: original.path };
  const messagesRef = {
    current: [
      { role: "system", content: "sys" },
      { role: "user", content: "Organize my library" },
      { role: "assistant", content: "By decade?" },
    ] as Message[],
  };
  const store = {
    messages: messagesRef.current,
    sessionId: original.id,
    sessionPath: original.path,
  };
  let api!: ReturnType<typeof useSessionPersistence>;
  function Harness() {
    api = useSessionPersistence({
      sessionManagerRef: { current: manager },
      sessionPathRef,
      sessionStatsRef: { current: createSessionStats({ sessionId: original.id }) },
      persistedIndexRef: { current: 1 },
      messagesRef,
      turnMetricsRef: { current: [] },
      cwdRef: { current: cwd },
      currentProvider: "anthropic",
      currentModel: "test",
      sessionStore: store,
    });
    return null;
  }
  const app = render(<Harness />, { patchConsole: false });
  try {
    await vi.waitFor(() => expect(api).toBeDefined());
    const append = fs.appendFile;
    const fail = vi
      .spyOn(fs, "appendFile")
      .mockImplementationOnce(append)
      .mockRejectedValueOnce(new Error("write failed"));
    try {
      await expect(api.persistCheckpoint({ kind: "plan", messages: [] })).rejects.toThrow(
        "write failed",
      );
    } finally {
      fail.mockRestore();
    }
    expect(sessionPathRef.current).toBe(original.path);
    const flushing = api.persistNewMessages();
    const request: Message = { role: "user", content: "Yes" };
    messagesRef.current.push(request);
    const compacted: Message[] = [
      messagesRef.current[0]!,
      { role: "user", content: "[Previous conversation summary]\ninternal" },
      request,
    ];
    await api.persistCheckpoint({ kind: "compaction", messages: compacted, retainedCount: 1 });
    await flushing;
    const middle = await manager.load(original.path);
    expect(middle.header).toMatchObject({ parentSessionId: original.id, retainedMessageCount: 1 });
    expect(manager.getMessages(middle.entries)).toEqual(compacted.slice(1));
    messagesRef.current = [...compacted, { role: "assistant", content: "Here is the plan." }];
    const fresh: Message[] = [{ role: "system", content: "approved plan" }];
    await api.persistCheckpoint({ kind: "plan", messages: fresh });
    expect(store.messages).toEqual(fresh);
    messagesRef.current = [
      ...fresh,
      { role: "user", content: IMPLEMENT_PLAN_PROMPT },
      { role: "assistant", content: "Finished." },
    ];
    await api.persistNewMessages();

    expect(await manager.list(cwd)).toMatchObject([
      { path: store.sessionPath, preview: "Organize my library" },
    ]);
    const newest = await manager.load(original.path);
    expect(newest.header).toMatchObject({
      conversationId: original.id,
      parentSessionId: middle.header.id,
      generation: 2,
    });
    expect(manager.getMessages(newest.entries)).toEqual(messagesRef.current.slice(1));
    const selected = newest.entries.find(
      (entry) => entry.type === "message" && entry.message.role === "assistant",
    )!;
    const branch = await restoreTerminalHistory(manager, {
      ...newest,
      header: { ...newest.header, leafId: selected.id },
      entries: [
        ...newest.entries,
        {
          type: "message",
          id: "other",
          parentId: null,
          timestamp: new Date().toISOString(),
          message: { role: "assistant", content: "abandoned" },
        },
      ],
    });
    expect(branch).not.toContainEqual(expect.objectContaining({ text: "abandoned" }));
    expect(branch).toContainEqual(expect.objectContaining({ text: "Finished." }));
    expect(await restoreTerminalHistory(manager, newest)).toMatchObject([
      { kind: "user", text: "Organize my library" },
      { kind: "assistant", text: "By decade?" },
      { kind: "user", text: "Yes" },
      { kind: "assistant", text: "Here is the plan." },
      { kind: "plan_event", event: "approved" },
      { kind: "assistant", text: "Finished." },
      { kind: "info" },
    ]);
  } finally {
    app.unmount();
    restoreHome();
    await rm(home, { recursive: true, force: true });
  }
});
