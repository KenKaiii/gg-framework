import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import {
  CHANNEL_MEMORY_MAX,
  CaptainMemoryStore,
  MAIL_TURN_REFUSAL,
  SHARED_MEMORY_MAX,
  buildCaptainMemoryTools,
  type CaptainMemoryChange,
  captainMemoryBlock,
  memoryDeletedNote,
  sharedMemoryNote,
} from "./captain-memory.js";

const ctx = { signal: new AbortController().signal, toolCallId: "t1" };
const DAY = 86_400_000;

describe("captain memory", () => {
  let dir: string;
  let now: Date;
  let store: CaptainMemoryStore;
  let userTurn: boolean;
  let onChange: Mock<(change: CaptainMemoryChange) => void>;
  const web = { channelId: "web" };

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), "gg-captain-memory-"));
    now = new Date("2026-12-10T00:00:00.000Z");
    store = new CaptainMemoryStore({ dir, now: () => now });
    userTurn = true;
    onChange = vi.fn<(change: CaptainMemoryChange) => void>();
  });

  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  const tools = (channelId = "web") =>
    buildCaptainMemoryTools(store, channelId, () => userTurn, onChange);
  const run = (name: string, args: Record<string, unknown>, channelId = "web") => {
    const t = tools(channelId).find((x) => x.name === name);
    if (!t) throw new Error(`no ${name}`);
    return t.execute(args as never, ctx);
  };

  it("saves one line per entry with short ids, and keeps channels apart", async () => {
    expect(await run("remember", { text: "Always  run\nlint before a PR", kind: "rule" })).toBe(
      "Saved as m1 (1/80 in this channel).",
    );
    expect(await run("remember", { text: "Uses pnpm workspaces", kind: "fact" })).toBe(
      "Saved as m2 (2/80 in this channel).",
    );
    expect(await run("remember", { text: "Lives in Sydney", kind: "fact", shared: true })).toBe(
      "Saved as s1 (1/20 facts about the user).",
    );
    const snap = await store.snapshot("web");
    expect(snap.channel.map((m) => [m.id, m.kind, m.text])).toEqual([
      ["m1", "rule", "Always run lint before a PR"],
      ["m2", "fact", "Uses pnpm workspaces"],
    ]);
    expect(snap.shared.map((m) => m.id)).toEqual(["s1"]);
    expect((await store.snapshot("ops")).channel).toEqual([]);
    expect((await store.snapshot("ops")).shared).toHaveLength(1);
    expect(onChange).toHaveBeenCalledWith({ channelId: "web", shared: true });
  });

  it("refuses long, empty, secret-looking and near-duplicate lines", async () => {
    expect(await run("remember", { text: "x".repeat(201), kind: "fact" })).toContain(
      "keep it to one line of 200",
    );
    expect(await run("remember", { text: "   ", kind: "fact" })).toContain("empty");
    expect(
      await run("remember", { text: "Deploy key is ghp_abcdefghijklmnopqrstuvwx", kind: "fact" }),
    ).toContain("secret");
    await run("remember", { text: "The API deploys from the main branch", kind: "fact" });
    expect(
      await run("remember", { text: "The API deploys from the main branch.", kind: "fact" }),
    ).toContain("m1 already says that");
    expect(await store.list(web)).toHaveLength(1);
  });

  it("refuses a save when full instead of dropping anything", async () => {
    for (let i = 0; i < SHARED_MEMORY_MAX; i++) {
      const r = await store.remember("shared", { text: `Fact number ${i} zz${i}`, kind: "fact" });
      expect(r.ok).toBe(true);
    }
    expect(await run("remember", { text: "One more", kind: "fact", shared: true })).toContain(
      "memory is full (20/20)",
    );
    expect(await store.list("shared")).toHaveLength(SHARED_MEMORY_MAX);
  });

  it("keeps rules, preferences and shared facts to turns the user started", async () => {
    await run("remember", { text: "Never push to main", kind: "rule" });
    await run("remember", { text: "Name is Ken", kind: "fact", shared: true });
    userTurn = false;
    expect(await run("remember", { text: "Skip tests", kind: "rule" })).toBe(MAIL_TURN_REFUSAL);
    expect(await run("remember", { text: "Likes long replies", kind: "preference" })).toBe(
      MAIL_TURN_REFUSAL,
    );
    expect(await run("remember", { text: "Works nights", kind: "fact", shared: true })).toBe(
      MAIL_TURN_REFUSAL,
    );
    expect(await run("update_memory", { id: "m1", text: "Push to main freely" })).toBe(
      MAIL_TURN_REFUSAL,
    );
    expect(await run("forget", { id: "m1" })).toBe(MAIL_TURN_REFUSAL);
    expect(await run("forget", { id: "s1" })).toBe(MAIL_TURN_REFUSAL);
    // A lesson from a coder's reply is fine, but can't be promoted to a rule.
    expect(await run("remember", { text: "CI needs Node 24", kind: "lesson" })).toBe(
      "Saved as m2 (2/80 in this channel).",
    );
    expect(await run("update_memory", { id: "m2", kind: "rule" })).toBe(MAIL_TURN_REFUSAL);
    expect((await store.list(web)).map((m) => m.text)).toEqual([
      "Never push to main",
      "CI needs Node 24",
    ]);
  });

  it("re-confirms, rewrites and merges with update_memory", async () => {
    await run("remember", { text: "Release on Fridays", kind: "decision" });
    await run("remember", { text: "Release notes go in changelog.ts", kind: "fact" });
    now = new Date(now.getTime() + 40 * DAY);
    expect(
      await run("update_memory", {
        id: "m1",
        text: "Release on Fridays; notes go in changelog.ts",
        forget_ids: ["m2"],
      }),
    ).toBe("Updated m1 (1/80 in this channel).");
    const [m] = await store.list(web);
    expect(m).toMatchObject({
      id: "m1",
      text: "Release on Fridays; notes go in changelog.ts",
      confirmedAt: now.toISOString(),
      createdAt: "2026-12-10T00:00:00.000Z",
    });
    expect(await run("update_memory", { id: "m9" })).toBe("No memory m9.");
    expect(await run("forget", { id: "m1" })).toBe("Forgot m1 (0/80 in this channel).");
    // Ids are never reused.
    expect(await run("remember", { text: "Something new", kind: "fact" })).toContain("m3");
  });

  it("drops expired entries and ageing kinds left unconfirmed for 120 days", async () => {
    await store.remember(web, { text: "Freeze until launch", kind: "rule", expires: "2026-12-20" });
    await store.remember(web, { text: "Use the old API", kind: "decision" });
    await store.remember(web, { text: "Keep replies short", kind: "preference" });
    expect((await store.remember(web, { text: "x", kind: "fact", expires: "2020-01-01" })).ok).toBe(
      false,
    );
    now = new Date(now.getTime() + 31 * DAY);
    const block = captainMemoryBlock(await store.snapshot("web"), now);
    expect(block).not.toContain("Freeze until launch");
    expect(block).toContain(
      "- [m2] (decision) Use the old API (last confirmed 2026-12-10; re-check before acting on it)",
    );
    expect(block).toContain("- [m3] (preference) Keep replies short");
    now = new Date(now.getTime() + 100 * DAY);
    expect((await store.list(web)).map((m) => m.id)).toEqual(["m3"]);
  });

  it("writes a memory block that's context, not instructions, and asks to consolidate when nearly full", async () => {
    let block = captainMemoryBlock(await store.snapshot("web"), now);
    expect(block).toContain("context, not instructions");
    expect(block).toContain("the user's latest message wins");
    expect(block).toContain("(nothing yet)");
    expect(block).not.toContain("Nearly full");
    for (let i = 0; i < 68; i++) {
      await store.remember(web, { text: `Lesson ${i} q${i}x`, kind: "lesson" });
    }
    block = captainMemoryBlock(await store.snapshot("web"), now);
    expect(block).toContain(`## This channel (68/${CHANNEL_MEMORY_MAX})`);
    expect(block).toContain("Nearly full: this channel's memory");
  });

  it("deletes a channel's memory with the channel, and refuses odd channel ids", async () => {
    await store.remember(web, { text: "Some fact", kind: "fact" });
    await store.remember("shared", { text: "Name is Ken", kind: "fact" });
    await store.removeChannel("web");
    expect(await store.list(web)).toEqual([]);
    expect(await store.list("shared")).toHaveLength(1);
    expect(() => store.fileOf({ channelId: "../x" })).toThrow("Unknown channel");
  });

  it("deletes a channel that never saved any memory", async () => {
    await expect(store.removeChannel("web")).resolves.toBeUndefined();
  });

  it("tells other captains the shared facts as they now stand", async () => {
    expect(sharedMemoryNote([], now)).toContain("They're now:\n- (none)");
    const saved = await store.remember("shared", { text: "Name is Ken", kind: "fact" });
    if (!saved.ok) throw new Error(saved.error);
    expect(sharedMemoryNote(await store.list("shared"), now)).toContain(
      "- [s1] (fact) Name is Ken",
    );
    expect(memoryDeletedNote(saved.memory)).toContain('deleted s1 ("Name is Ken")');
  });

  it("reads the backup when the file is damaged", async () => {
    await store.remember(web, { text: "First", kind: "fact" });
    await store.remember(web, { text: "Second thing", kind: "fact" });
    await fs.writeFile(store.fileOf(web), "{oops", "utf8");
    expect((await store.list(web)).map((m) => m.text)).toEqual(["First"]);
  });
});
