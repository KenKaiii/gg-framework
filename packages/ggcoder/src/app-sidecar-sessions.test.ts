import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CHAT_FOLDER_NAME, chatAgentSessionsDir } from "./chat-agents/index.js";
import { listSidecarSessions, pageProjectSessions } from "./app-sidecar-sessions.js";
import { motionSessionsDir } from "./motion-agent/motion-agent.js";
import { encodeCwd } from "@kenkaiiii/gg-engine/internal/core/encode-cwd.js";
import {
  archiveColdSession,
  archiveSessionPath,
} from "@kenkaiiii/gg-engine/internal/core/session-storage.js";

/**
 * Write a Claude Code transcript into a fixture `~/.claude/projects` dir.
 * Claude's directory encoding is ambiguous, so the cwd it records inside the
 * records — not the folder name — is what discovery matches on.
 */
async function writeClaudeTranscript(
  homeDir: string,
  cwd: string,
  sessionId: string,
  prompt: string,
): Promise<string> {
  // The folder name is deliberately only *shaped* like Claude's encoding: since
  // discovery reads the cwd out of the records, the exact name is irrelevant to
  // what these tests assert. It does have to be a VALID single directory name on
  // the host though — collapsing only "/" left Windows paths as `-C:\Users\...`,
  // whose drive colon and backslashes made `mkdir` fail with ENOENT. Fold both
  // separators and the drive colon into dashes so the fixture is portable.
  const encoded = `-${cwd.replace(/[\\/:]/g, "-")}`;
  const projectDir = path.join(homeDir, ".claude", "projects", encoded);
  await fs.mkdir(projectDir, { recursive: true });
  const file = path.join(projectDir, `${sessionId}.jsonl`);
  const stamp = new Date().toISOString();
  const records = [
    {
      parentUuid: null,
      isSidechain: false,
      type: "user",
      uuid: "u1",
      timestamp: stamp,
      cwd,
      message: { role: "user", content: prompt },
    },
    {
      parentUuid: "u1",
      isSidechain: false,
      type: "assistant",
      uuid: "a1",
      timestamp: stamp,
      cwd,
      message: { role: "assistant", content: [{ type: "text", text: "On it." }] },
    },
  ];
  await fs.writeFile(file, records.map((record) => JSON.stringify(record)).join("\n") + "\n");
  return file;
}

/** Write a Codex rollout into a fixture `~/.codex/sessions` dir. */
async function writeCodexTranscript(homeDir: string, cwd: string, prompt: string): Promise<void> {
  const dir = path.join(homeDir, ".codex", "sessions", "2026", "12", "15");
  await fs.mkdir(dir, { recursive: true });
  const stamp = new Date().toISOString();
  const records = [
    { timestamp: stamp, type: "session_meta", payload: { id: "cx-1", timestamp: stamp, cwd } },
    {
      timestamp: stamp,
      type: "response_item",
      payload: { type: "message", role: "user", content: [{ type: "input_text", text: prompt }] },
    },
  ];
  await fs.writeFile(
    path.join(dir, "rollout-2026-12-15T00-00-00-cx-1.jsonl"),
    records.map((record) => JSON.stringify(record)).join("\n") + "\n",
  );
}

async function writeSessions(
  sessionsRoot: string,
  cwd: string,
  prefix: string,
  count: number,
): Promise<void> {
  const projectSessionsDir = path.join(sessionsRoot, encodeCwd(cwd));
  await fs.mkdir(projectSessionsDir, { recursive: true });

  for (let index = 0; index < count; index++) {
    const timestamp = new Date(Date.now() + index * 1_000).toISOString();
    const file = path.join(projectSessionsDir, `${prefix}-${index}.jsonl`);
    const records = [
      {
        type: "session",
        version: 2,
        id: `${prefix}-${index}`,
        conversationId: `${prefix}-${index}`,
        timestamp,
        cwd,
        provider: "anthropic",
        model: "claude-sonnet-5",
      },
      {
        type: "message",
        id: `${prefix}-message-${index}`,
        timestamp,
        message: { role: "user", content: `Session ${index}` },
      },
    ];
    await fs.writeFile(file, records.map((record) => JSON.stringify(record)).join("\n") + "\n");
    const modified = new Date(timestamp);
    await fs.utimes(file, modified, modified);
  }
}

describe("gg-app sidecar session listings", () => {
  let tmp: string;
  let cwd: string;
  let coderSessionsDir: string;

  beforeEach(async () => {
    tmp = await fs.mkdtemp(path.join(os.tmpdir(), "gg-sidecar-sessions-"));
    cwd = path.join(tmp, "project");
    coderSessionsDir = path.join(tmp, "sessions");
    await fs.mkdir(cwd, { recursive: true });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await fs.rm(tmp, { recursive: true, force: true });
  });

  it("returns up to 30 chat sessions while coding remains capped at 5", async () => {
    await writeSessions(coderSessionsDir, cwd, "coding", 31);
    await writeSessions(chatAgentSessionsDir(coderSessionsDir, "general"), cwd, "chat", 31);

    const codingSessions = await listSidecarSessions(cwd, null, coderSessionsDir);
    const chatSessions = await listSidecarSessions(cwd, "all", coderSessionsDir);

    expect(codingSessions).toHaveLength(5);
    expect(codingSessions.map((session) => session.id)).toEqual([
      "coding-30",
      "coding-29",
      "coding-28",
      "coding-27",
      "coding-26",
    ]);
    expect(chatSessions).toHaveLength(30);
    expect(chatSessions[0]).toMatchObject({ id: "chat-30", chatAgent: "general" });
    expect(chatSessions.at(-1)).toMatchObject({ id: "chat-1", chatAgent: "general" });
  });

  // Regression: only a project's 5 newest sessions could ever be reached from the app.
  it("pages a project's sessions and says when older ones exist", async () => {
    await writeSessions(coderSessionsDir, cwd, "coding", 31);

    const first = await pageProjectSessions(cwd, coderSessionsDir, { limit: 3 });
    expect(first.sessions.map((s) => s.id)).toEqual(["coding-30", "coding-29", "coding-28"]);
    expect(first.sessions[0]?.conversationId).toBe("coding-30");
    expect(first.hasMore).toBe(true);

    const deep = await pageProjectSessions(cwd, coderSessionsDir, { limit: 13 });
    expect(deep.sessions).toHaveLength(13);
    const all = await pageProjectSessions(cwd, coderSessionsDir, { limit: 40 });
    expect(all.sessions).toHaveLength(31);
    expect(all.hasMore).toBe(false);
  });

  it("leaves Play's teammate jobs out of a project's lists", async () => {
    await writeSessions(coderSessionsDir, cwd, "coding", 8);
    const dir = path.join(coderSessionsDir, encodeCwd(cwd));
    const hidden = new Set(["coding-7", "coding-6"].map((id) => path.join(dir, `${id}.jsonl`)));
    const listed = await listSidecarSessions(cwd, null, coderSessionsDir, [], hidden);
    expect(listed.map((s) => s.id)).toEqual([
      "coding-5",
      "coding-4",
      "coding-3",
      "coding-2",
      "coding-1",
    ]);
    const page = await pageProjectSessions(cwd, coderSessionsDir, { limit: 3, hidden });
    expect(page.sessions.map((s) => s.id)).toEqual(["coding-5", "coding-4", "coding-3"]);
    expect(page.hasMore).toBe(true);
    const found = await pageProjectSessions(cwd, coderSessionsDir, {
      limit: 20,
      query: "session 7",
      hidden,
    });
    expect(found.sessions).toEqual([]);
  });

  it("matches older recorded branches, run outcomes, PR cards and issue numbers before cutting the page", async () => {
    await writeSessions(coderSessionsDir, cwd, "older", 25);
    const file = path.join(coderSessionsDir, encodeCwd(cwd), "older-0.jsonl");
    await fs.appendFile(
      file,
      [
        { type: "custom", kind: "workspace_checkout", data: { branch: "topic/Inbox", cwd } },
        { type: "custom", kind: "run_started", data: { version: 1, generation: 4 } },
        {
          type: "custom",
          kind: "run_finished",
          data: { version: 1, generation: 4, outcome: "failed" },
        },
        {
          type: "custom",
          kind: "app_transcript_marker",
          data: { version: 1, kind: "pr_card", data: { number: 82 } },
        },
        {
          type: "message",
          message: { role: "user", content: "Follow https://github.com/a/b/issues/19" },
        },
      ]
        .map((v) => JSON.stringify(v))
        .join("\n") + "\n",
    );
    for (const query of ["failed", "TOPIC/inbox", "#82", "#19", "#8"]) {
      const result = await pageProjectSessions(cwd, coderSessionsDir, { limit: 1, query });
      expect(
        result.sessions.map((s) => s.id),
        query,
      ).toEqual(query === "#8" ? [] : ["older-0"]);
    }
  });

  it("searches a project's whole history, not just its newest sessions", async () => {
    await writeSessions(coderSessionsDir, cwd, "coding", 31);

    const found = await pageProjectSessions(cwd, coderSessionsDir, {
      limit: 20,
      query: "session 2",
    });
    // "Session 2" and "Session 20".."Session 29": the oldest is far past any page.
    expect(found.sessions.map((s) => s.id).sort()).toEqual(
      ["coding-2", ...Array.from({ length: 10 }, (_, i) => `coding-2${i}`)].sort(),
    );
    expect(found.sessions[0]?.id).toBe("coding-29");
    expect(found.sessions[0]?.conversationId).toBe("coding-29");
    expect(found.sessions.every((s) => (s.createdMs ?? 0) > 0)).toBe(true);
    expect(found.hasMore).toBe(false);
  });

  it("leaves Claude Code and Codex transcripts out of a project's lists", async () => {
    const home = path.join(tmp, "home");
    await writeClaudeTranscript(home, cwd, "cc-session-1", "Foreign prompt.");
    await writeCodexTranscript(home, cwd, "Codex prompt.");
    await writeSessions(coderSessionsDir, cwd, "coding", 2);
    vi.spyOn(os, "homedir").mockReturnValue(home);

    const listed = await listSidecarSessions(cwd, null, coderSessionsDir);
    const page = await pageProjectSessions(cwd, coderSessionsDir, { limit: 20 });
    const found = await pageProjectSessions(cwd, coderSessionsDir, { limit: 20, query: "prompt" });

    for (const sessions of [listed, page.sessions, found.sessions]) {
      expect(sessions.every((session) => session.source === undefined)).toBe(true);
    }
    expect(listed.map((s) => s.id)).toEqual(["coding-1", "coding-0"]);
    expect(page.sessions.map((s) => s.id)).toEqual(["coding-1", "coding-0"]);
    expect(page.hasMore).toBe(false);
    expect(found).toEqual({ sessions: [], hasMore: false });
  });

  it("lists only Motion's own sessions for the motion query", async () => {
    await writeSessions(coderSessionsDir, cwd, "coding", 2);
    await writeSessions(chatAgentSessionsDir(coderSessionsDir, "general"), cwd, "chat", 2);
    await writeSessions(motionSessionsDir(coderSessionsDir), cwd, "motion", 3);

    const motionSessions = await listSidecarSessions(cwd, "motion", coderSessionsDir);
    const chatSessions = await listSidecarSessions(cwd, "all", coderSessionsDir);

    expect(motionSessions.map((session) => session.id)).toEqual([
      "motion-2",
      "motion-1",
      "motion-0",
    ]);
    expect(chatSessions.some((session) => session.id.startsWith("motion"))).toBe(false);
  });

  it("lists chats saved in the GG Chat folder alongside older ones saved against the projects root", async () => {
    const chatRoot = chatAgentSessionsDir(coderSessionsDir, "general");
    const chatFolder = path.join(cwd, CHAT_FOLDER_NAME);
    await writeSessions(chatRoot, cwd, "legacy", 1);
    await writeSessions(chatRoot, chatFolder, "current", 1);

    const all = await listSidecarSessions(chatFolder, "all", coderSessionsDir);
    const general = await listSidecarSessions(chatFolder, "general", coderSessionsDir);
    const legacyRoot = await listSidecarSessions(cwd, "all", coderSessionsDir);

    expect(all.map((session) => session.id).sort()).toEqual(["current-0", "legacy-0"]);
    expect(general.map((session) => session.id).sort()).toEqual(["current-0", "legacy-0"]);
    expect(legacyRoot.map((session) => session.id)).toEqual(["legacy-0"]);
  });

  it("lists archived coding and chat sessions once despite their redirect counterparts", async () => {
    const chatRoot = chatAgentSessionsDir(coderSessionsDir, "general");
    await writeSessions(coderSessionsDir, cwd, "coding-archive", 1);
    await writeSessions(chatRoot, cwd, "chat-archive", 1);
    const codingPlain = path.join(coderSessionsDir, encodeCwd(cwd), "coding-archive-0.jsonl");
    const chatPlain = path.join(chatRoot, encodeCwd(cwd), "chat-archive-0.jsonl");
    await Promise.all([archiveColdSession(codingPlain), archiveColdSession(chatPlain)]);

    const codingSessions = await listSidecarSessions(cwd, null, coderSessionsDir);
    const chatSessions = await listSidecarSessions(cwd, "general", coderSessionsDir);
    expect(codingSessions).toHaveLength(1);
    expect(codingSessions[0]?.path).toBe(archiveSessionPath(codingPlain));
    expect(chatSessions).toHaveLength(1);
    expect(chatSessions[0]?.path).toBe(archiveSessionPath(chatPlain));
  });
});
