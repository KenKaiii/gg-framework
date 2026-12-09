import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  CLAUDE_CODE_PRUNE_INTERVAL_MS,
  claudeCodeTranscriptExists,
  holdClaudeCodeTranscript,
  pruneClaudeCodeTranscripts,
  pruneClaudeCodeTranscriptsDaily,
} from "./transcripts.js";

const DAY_MS = 86_400_000;
let configDir: string;
let project: string;

async function write(relative: string, ageDays: number): Promise<string> {
  const file = path.join(project, relative);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, "x".repeat(100));
  const at = new Date(Date.now() - ageDays * DAY_MS);
  await fs.utimes(file, at, at);
  return file;
}

const exists = (file: string) =>
  fs.stat(file).then(
    () => true,
    () => false,
  );

beforeEach(async () => {
  configDir = await fs.mkdtemp(path.join(os.tmpdir(), "gg-cc-transcripts-"));
  project = path.join(configDir, "projects", "-tmp-proj");
});

afterEach(async () => {
  await fs.rm(configDir, { recursive: true, force: true });
});

describe("pruneClaudeCodeTranscripts", () => {
  it("deletes an old transcript and its folder, and keeps a recent one, a live one and everything else", async () => {
    const old = await write("old.jsonl", 8);
    // Regression: the transcript went but its tool results stayed until Claude Code's own 30 days.
    const toolResult = await write(path.join("old", "tool-results", "result.jsonl"), 30);
    const recent = await write("recent.jsonl", 6);
    const recentResult = await write(path.join("recent", "tool-results", "shot.png"), 30);
    const live = await write("live.jsonl", 30);
    const notATranscript = await write("old-notes.json", 30);
    const outside = path.join(configDir, "settings.jsonl");
    await fs.writeFile(outside, "{}");
    await fs.utimes(outside, new Date(0), new Date(0));

    const release = holdClaudeCodeTranscript("live");
    try {
      expect(await pruneClaudeCodeTranscripts({ configDir })).toEqual({
        staleFiles: 1,
        deletedFiles: 1,
        deletedFolders: 1,
        freedBytes: 200,
      });
      expect(await exists(old)).toBe(false);
      expect(await exists(path.join(project, "old"))).toBe(false);
      expect(await exists(toolResult)).toBe(false);
      for (const kept of [recent, recentResult, live, notATranscript, outside]) {
        expect(await exists(kept), kept).toBe(true);
      }
    } finally {
      release();
    }

    // Released (its chat closed), the old live transcript goes on the next pass.
    expect((await pruneClaudeCodeTranscripts({ configDir })).deletedFiles).toBe(1);
    expect(await exists(live)).toBe(false);
  });

  it("does nothing when Claude Code has never run or retention is off", async () => {
    const none = { staleFiles: 0, deletedFiles: 0, deletedFolders: 0, freedBytes: 0 };
    expect(await pruneClaudeCodeTranscripts({ configDir })).toEqual(none);
    const old = await write("old.jsonl", 30);
    expect(await pruneClaudeCodeTranscripts({ configDir, maxAgeDays: 0 })).toEqual(none);
    expect(await exists(old)).toBe(true);
  });
});

describe("session folders left without a transcript", () => {
  const orphan = "11111111-2222-4333-8444-555555555555";
  const fresh = "66666666-7777-4888-9999-aaaaaaaaaaaa";

  it("go once nothing in them is newer than the cutoff", async () => {
    const old = await write(path.join(orphan, "tool-results", "a.txt"), 20);
    await fs.utimes(path.join(project, orphan, "tool-results"), new Date(0), new Date(0));
    await fs.utimes(path.join(project, orphan), new Date(0), new Date(0));
    const stillWritten = await write(path.join(fresh, "tool-results", "b.txt"), 1);
    // Not a session's folder: never touched, however old.
    const memory = await write(path.join("memory", "notes.md"), 90);

    const result = await pruneClaudeCodeTranscripts({ configDir });
    expect(result).toMatchObject({ deletedFiles: 0, deletedFolders: 1, freedBytes: 100 });
    expect(await exists(old)).toBe(false);
    expect(await exists(stillWritten)).toBe(true);
    expect(await exists(memory)).toBe(true);
  });

  it("are never followed through a symlink", async () => {
    const elsewhere = await fs.mkdtemp(path.join(os.tmpdir(), "gg-cc-elsewhere-"));
    try {
      const precious = path.join(elsewhere, "keep.txt");
      await fs.writeFile(precious, "x");
      await fs.utimes(precious, new Date(0), new Date(0));
      await fs.mkdir(project, { recursive: true });
      await fs.symlink(elsewhere, path.join(project, orphan));
      await pruneClaudeCodeTranscripts({ configDir });
      expect(await exists(precious)).toBe(true);
    } finally {
      await fs.rm(elsewhere, { recursive: true, force: true });
    }
  });
});

describe("pruneClaudeCodeTranscriptsDaily", () => {
  it("runs again once a day has passed, not only at start", async () => {
    const now = Date.now();
    const first = await write("first.jsonl", 8);
    await pruneClaudeCodeTranscriptsDaily(configDir, now);
    expect(await exists(first)).toBe(false);

    const second = await write("second.jsonl", 8);
    await pruneClaudeCodeTranscriptsDaily(configDir, now + 1000);
    expect(await exists(second)).toBe(true);
    await pruneClaudeCodeTranscriptsDaily(configDir, now + CLAUDE_CODE_PRUNE_INTERVAL_MS);
    expect(await exists(second)).toBe(false);
  });
});

describe("claudeCodeTranscriptExists", () => {
  it("finds a transcript in any project directory, by exact session id only", async () => {
    await write("abc.jsonl", 0);
    expect(await claudeCodeTranscriptExists(configDir, "abc")).toBe(true);
    expect(await claudeCodeTranscriptExists(configDir, "missing")).toBe(false);
    expect(await claudeCodeTranscriptExists(configDir, "../-tmp-proj/abc")).toBe(false);
    expect(await claudeCodeTranscriptExists(configDir, "")).toBe(false);
  });
});
