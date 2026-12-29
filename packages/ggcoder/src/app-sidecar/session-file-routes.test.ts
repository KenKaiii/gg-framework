import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanTitle,
  handleSessionFileRoutes,
  type LiveSessionFile,
} from "./session-file-routes.js";
import { listRecentSessions } from "@kenkaiiii/gg-engine/internal/core/project-discovery.js";
import { encodeCwd } from "@kenkaiiii/gg-engine/internal/core/encode-cwd.js";

let agentDir = "";
let sessionsDir = "";
let projectDir = "";

async function writeSession(
  name: string,
  id: string,
  conversationId: string,
  prompt: string,
): Promise<string> {
  const file = path.join(sessionsDir, name);
  const header = {
    type: "session",
    version: 2,
    id,
    conversationId,
    timestamp: new Date().toISOString(),
    cwd: "/p",
    leafId: null,
  };
  const message = {
    type: "message",
    id: `${id}-m`,
    parentId: null,
    timestamp: new Date().toISOString(),
    message: { role: "user", content: prompt },
  };
  await fs.writeFile(file, `${JSON.stringify(header)}\n${JSON.stringify(message)}\n`);
  return file;
}

async function post(
  live: LiveSessionFile[],
  url: string,
  body: unknown,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const server = http.createServer((req, res) => {
    handleSessionFileRoutes(req, res, req.url ?? "", req.method ?? "", {
      agentDir,
      liveSessions: () => live,
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  try {
    const { port } = server.address() as AddressInfo;
    const res = await fetch(`http://127.0.0.1:${port}${url}`, {
      method: "POST",
      body: JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  } finally {
    await new Promise((done) => server.close(done));
  }
}

beforeEach(async () => {
  agentDir = await fs.mkdtemp(path.join(os.tmpdir(), "gg-session-files-"));
  projectDir = "/p";
  sessionsDir = path.join(agentDir, "sessions", encodeCwd(projectDir));
  await fs.mkdir(sessionsDir, { recursive: true });
});
afterEach(async () => {
  await fs.rm(agentDir, { recursive: true, force: true });
});

describe("session file routes", () => {
  it("renames a session that isn't open, and the list shows the new title", async () => {
    const file = await writeSession("a.jsonl", "a", "a", "how do i use voice mode");
    const res = await post([], "/sessions/rename", { path: file, title: "  Voice   mode  " });
    expect(res).toEqual({ status: 200, body: { title: "Voice mode" } });
    const listed = await listRecentSessions(projectDir, 5, path.join(agentDir, "sessions"));
    expect(listed[0]?.preview).toBe("Voice mode");
    expect(listed[0]?.sessionLabel).toBe("Voice mode");
  });

  it("renames an open session through the session itself", async () => {
    const file = await writeSession("a.jsonl", "a", "a", "hi");
    const rename = vi.fn(async () => {});
    const res = await post([{ path: file, rename }], "/sessions/rename", {
      path: file,
      title: "Greeting",
    });
    expect(res.status).toBe(200);
    expect(rename).toHaveBeenCalledWith("Greeting");
  });

  it("moves every checkpoint of a conversation and its images to the trash, leaving others", async () => {
    const first = await writeSession("a1.jsonl", "a1", "conv-a", "first");
    const newest = await writeSession("a2.jsonl", "a2", "conv-a", "after compaction");
    await fs.mkdir(`${newest}.assets`);
    await fs.writeFile(path.join(`${newest}.assets`, "shot.png"), "x");
    const other = await writeSession("b.jsonl", "b", "conv-b", "keep me");

    const res = await post([], "/sessions/trash", { path: newest });

    expect(res.status).toBe(200);
    const dest = String(res.body.trashedTo);
    expect(dest.startsWith(path.join(agentDir, "trash", "sessions"))).toBe(true);
    expect((await fs.readdir(dest)).sort()).toEqual(["a1.jsonl", "a2.jsonl", "a2.jsonl.assets"]);
    await expect(fs.access(first)).rejects.toThrow();
    await expect(fs.access(other)).resolves.toBeUndefined();
  });

  it("refuses to trash a conversation that is open in a window", async () => {
    const file = await writeSession("a.jsonl", "a", "a", "hi");
    const res = await post([{ path: file, rename: async () => {} }], "/sessions/trash", {
      path: file,
    });
    expect(res.status).toBe(409);
    await expect(fs.access(file)).resolves.toBeUndefined();
  });

  it("refuses anything that isn't a session file inside ~/.gg", async () => {
    const outside = path.join(os.tmpdir(), `gg-not-a-session-${process.pid}.jsonl`);
    await fs.writeFile(outside, `${JSON.stringify({ type: "session", id: "x" })}\n`);
    try {
      const notSession = path.join(sessionsDir, "notes.jsonl");
      await fs.writeFile(notSession, '{"hello":1}\n');
      for (const target of [
        outside,
        notSession,
        path.join(agentDir, "settings.json"),
        "../../etc/passwd",
      ]) {
        const res = await post([], "/sessions/trash", { path: target });
        expect(res.status).toBe(400);
      }
      await expect(fs.access(outside)).resolves.toBeUndefined();
      await expect(fs.access(notSession)).resolves.toBeUndefined();
    } finally {
      await fs.rm(outside, { force: true });
    }
  });

  it("cleans a typed title to one line within the cap", () => {
    expect(cleanTitle(" a\n b ")).toBe("a b");
    expect(cleanTitle("   ")).toBeNull();
    expect(cleanTitle("x".repeat(200))?.length).toBe(80);
  });
});
