import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  activeFixAllRoots,
  fixAllJournalPath,
  loadFixAllJournal,
  markJournalLive,
  removeFixAllJournal,
  saveFixAllJournal,
  type FixAllJournal,
} from "./fix-all-journal.js";

let dir: string;
beforeEach(() => {
  dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "gg-fixall-journal-")));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const journal = (patch: Partial<FixAllJournal> = {}): FixAllJournal => ({
  version: 1,
  status: "running",
  step: "fixing",
  reason: null,
  root: "/repo",
  branch: "gg/fix-all-20261202-0905",
  base: "a".repeat(40),
  checkpoint: "a".repeat(40),
  commits: [],
  startCount: 3,
  steps: 1,
  failStreak: 0,
  restructureConfirmed: false,
  settled: [],
  retried: {},
  current: null,
  done: [],
  setAside: [],
  needsYou: [],
  next: [],
  queued: 0,
  discard: [],
  startedAt: "2026-12-02T09:05:00.000Z",
  updatedAt: "2026-12-02T09:05:00.000Z",
  ...patch,
});

describe("fix all journal", () => {
  it("keys by checkout under the state dir", () => {
    const a = fixAllJournalPath(dir, "/repo");
    expect(a).toMatch(/[0-9a-f]{16}\.fix-all\.json$/);
    expect(path.dirname(a)).toBe(dir);
    expect(fixAllJournalPath(dir, "/other")).not.toBe(a);
  });

  it("round-trips, and reads a running journal as live only while this process runs it", async () => {
    const file = fixAllJournalPath(dir, "/repo");
    await saveFixAllJournal(file, journal());
    markJournalLive(file, true);
    expect(await loadFixAllJournal(file)).toEqual({ journal: journal(), interrupted: false });
    markJournalLive(file, false);
    expect((await loadFixAllJournal(file))?.interrupted).toBe(true);
    await saveFixAllJournal(file, journal({ status: "paused" }));
    expect((await loadFixAllJournal(file))?.interrupted).toBe(false);
    await removeFixAllJournal(file);
    expect(await loadFixAllJournal(file)).toBeNull();
  });

  it("treats a corrupt or foreign file as none", async () => {
    const file = path.join(dir, "x.fix-all.json");
    fs.writeFileSync(file, "{not json");
    expect(await loadFixAllJournal(file)).toBeNull();
    fs.writeFileSync(file, JSON.stringify({ ...journal(), version: 2 }));
    expect(await loadFixAllJournal(file)).toBeNull();
    fs.writeFileSync(file, JSON.stringify({ ...journal(), branch: 5 }));
    expect(await loadFixAllJournal(file)).toBeNull();
  });

  it("leaves no temp file behind when a write fails", async () => {
    // A folder where the file should go: the rename can't replace it.
    const file = path.join(dir, "blocked.fix-all.json");
    fs.mkdirSync(file);
    fs.writeFileSync(path.join(file, "keep"), "1");
    await expect(saveFixAllJournal(file, journal())).rejects.toThrow();
    expect(fs.readdirSync(dir)).toEqual(["blocked.fix-all.json"]);
  });
});

describe("activeFixAllRoots", () => {
  it("lists the roots of runs going or waiting, not finished or stopped ones", async () => {
    for (const [root, status] of [
      ["/a", "running"],
      ["/b", "paused"],
      ["/c", "gate"],
      ["/d", "done"],
      ["/e", "stopped"],
    ] as const) {
      await saveFixAllJournal(fixAllJournalPath(dir, root), journal({ root, status }));
    }
    expect((await activeFixAllRoots(dir)).sort()).toEqual(["/a", "/b", "/c"]);
    expect(await activeFixAllRoots(path.join(dir, "missing"))).toEqual([]);
  });
});
