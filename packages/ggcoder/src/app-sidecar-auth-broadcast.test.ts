import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawn, type ChildProcessByStdio } from "node:child_process";
import type { Readable } from "node:stream";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { bundleFromSource } from "./test-support/source-bundle.js";
import { keepAliveWhileOwnerLives } from "@kenkaiiii/gg-engine/internal/test-support/keep-alive.js";
import { realpathNative } from "@kenkaiiii/gg-engine/internal/utils/git.js";
import {
  APP_MARKER_CUSTOM_KIND,
  processIsAlive,
  SessionManager,
} from "@kenkaiiii/gg-engine/internal/core/session-manager.js";
import { chatAgentSessionsDir, chatWorkspaceDir } from "./chat-agents/shared.js";

/**
 * Boots the REAL app sidecar daemon and drives it over HTTP, because the bug
 * being covered is cross-session: connecting a provider in one window has to
 * refresh the model picker in every window. A per-session unit test cannot see
 * that — the whole failure lives in which SSE streams receive the frame.
 */
const SIDECAR_SOURCE = path.join(path.dirname(fileURLToPath(import.meta.url)), "app-sidecar.ts");
/** The real sidecar, bundled once from today's source. */
let SIDECAR = "";

beforeAll(async () => {
  SIDECAR = await bundleFromSource(SIDECAR_SOURCE);
}, 60_000);

afterAll(async () => {
  if (SIDECAR) await fs.rm(path.dirname(SIDECAR), { recursive: true, force: true });
});

let tmpHome: string;
let tmpProject: string;
type Daemon = ChildProcessByStdio<null, Readable, Readable>;
let daemon: Daemon | undefined;
let port = 0;
let token = "";
const openStreams: http.IncomingMessage[] = [];
// Removed after the daemon exits: Windows refuses to delete a folder it still has open.
const extraDirs: string[] = [];

/** Start the daemon on an ephemeral port and wait for its listening handshake. */
async function startDaemon(): Promise<void> {
  daemon = spawn(process.execPath, [SIDECAR], {
    cwd: tmpProject,
    env: {
      ...process.env,
      HOME: tmpHome,
      USERPROFILE: tmpHome,
      GG_APP_CWD: tmpProject,
      GG_APP_PORT: "0",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  port = await new Promise<number>((resolve, reject) => {
    let out = "";
    const timer = setTimeout(() => reject(new Error(`daemon never listened: ${out}`)), 60_000);
    daemon!.stdout.on("data", (chunk) => {
      out += chunk;
      const match = /GG_APP_LISTENING (\d+) (\S+)/.exec(out);
      if (match) {
        clearTimeout(timer);
        token = match[2];
        resolve(Number(match[1]));
      }
    });
    daemon!.on("error", reject);
    daemon!.on("exit", (code) => reject(new Error(`daemon exited (${code}): ${out}`)));
  });
}

function request(
  method: string,
  urlPath: string,
  opts: { session?: string; body?: unknown; token?: string; host?: string } = {},
): Promise<{ status: number; json: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const payload = opts.body === undefined ? undefined : JSON.stringify(opts.body);
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        path: urlPath,
        method,
        headers: {
          ...(payload ? { "content-type": "application/json" } : {}),
          ...(opts.session ? { "x-gg-session": opts.session } : {}),
          // Default to the real token; pass token: "" to exercise the 401 path.
          ...(opts.token !== undefined
            ? opts.token
              ? { "x-gg-token": opts.token }
              : {}
            : { "x-gg-token": token }),
          ...(opts.host ? { host: opts.host } : {}),
        },
      },
      (res) => {
        let raw = "";
        res.on("data", (c) => {
          raw += c;
        });
        res.on("end", () => {
          try {
            resolve({ status: res.statusCode ?? 0, json: raw ? JSON.parse(raw) : {} });
          } catch {
            resolve({ status: res.statusCode ?? 0, json: {} });
          }
        });
      },
    );
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

/** Open a window's SSE stream and collect the events it receives. */
function openEventStream(
  session: string,
): Promise<{ types: string[]; frames: { type: string; data?: Record<string, unknown> }[] }> {
  return new Promise((resolve, reject) => {
    const types: string[] = [];
    const frames: { type: string; data?: Record<string, unknown> }[] = [];
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        path: `/events?session=${session}`,
        method: "GET",
        headers: { "x-gg-token": token },
      },
      (res) => {
        openStreams.push(res);
        let buf = "";
        res.on("data", (chunk) => {
          buf += chunk;
          let split = buf.indexOf("\n\n");
          while (split !== -1) {
            const frame = buf.slice(0, split);
            buf = buf.slice(split + 2);
            for (const line of frame.split("\n")) {
              if (!line.startsWith("data: ")) continue;
              try {
                const parsed = JSON.parse(line.slice(6)) as {
                  type: string;
                  data?: Record<string, unknown>;
                };
                types.push(parsed.type);
                frames.push(parsed);
              } catch {
                // Non-JSON keepalives are not events.
              }
            }
            split = buf.indexOf("\n\n");
          }
        });
        resolve({ types, frames });
      },
    );
    req.on("error", reject);
    req.end();
  });
}

async function createSession(): Promise<string> {
  const res = await request("POST", "/session", {
    body: { mode: "code", cwd: tmpProject },
  });
  expect(res.status).toBe(200);
  return res.json.sessionId as string;
}

async function waitFor(predicate: () => boolean, timeoutMs = 15_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error("timed out waiting for condition");
    await new Promise((r) => setTimeout(r, 25));
  }
}

beforeEach(async () => {
  tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), "gg-models-home-"));
  tmpProject = await fs.mkdtemp(path.join(os.tmpdir(), "gg-models-project-"));
  await fs.mkdir(path.join(tmpHome, ".gg"), { recursive: true });
  // No auth.json: the daemon is boot-tolerant when logged out, which is exactly
  // the state a user is in right before they connect their first provider.
  await fs.writeFile(
    path.join(tmpHome, ".gg", "settings.json"),
    JSON.stringify({ autoCompact: false }),
  );
  await startDaemon();
});

afterEach(async ({ task }) => {
  for (const stream of openStreams.splice(0)) stream.destroy();
  const runningDaemon = daemon;
  daemon = undefined;
  if (runningDaemon && runningDaemon.exitCode === null && runningDaemon.signalCode === null) {
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, 10_000);
      runningDaemon.once("close", () => {
        clearTimeout(timer);
        resolve();
      });
      runningDaemon.kill("SIGKILL");
    });
  }
  // A daemon-side hang (seen once on Windows CI) leaves no trace in the test output.
  if (task.result?.state === "fail") await printSidecarLogTail();
  const removeOptions = { recursive: true, force: true, maxRetries: 10, retryDelay: 100 };
  await fs.rm(tmpHome, removeOptions);
  await fs.rm(tmpProject, removeOptions);
  for (const dir of extraDirs.splice(0)) await fs.rm(dir, removeOptions);
});

async function printSidecarLogTail(): Promise<void> {
  const logFile = path.join(tmpHome, ".gg", "gg-app-sidecar.log");
  const text = await fs.readFile(logFile, "utf-8").catch(() => "(no sidecar log)");
  console.error(`--- ${logFile} (last 200 lines) ---\n${text.split("\n").slice(-200).join("\n")}`);
}

describe("loopback daemon auth", () => {
  it("rejects requests without the per-launch token", async () => {
    const res = await request("POST", "/session", {
      body: { mode: "code", cwd: tmpProject },
      token: "",
    });
    expect(res.status).toBe(401);
  });

  it("rejects requests with a wrong token", async () => {
    const res = await request("GET", "/sessions/background", { token: "not-the-token" });
    expect(res.status).toBe(401);
  });

  it("rejects requests with a non-loopback Host (DNS rebinding)", async () => {
    const res = await request("GET", "/sessions/background", { host: "attacker.example" });
    expect(res.status).toBe(403);
  });
});

describe("a goal window reconnecting", () => {
  it("keeps the goal in the ready frame, as in GET /state", async () => {
    // Live bug: after a daemon restart the app swaps its state for the events
    // stream's "ready" frame, which had no `goal`, so a goal window turned
    // into a plain project screen.
    const goalDir = path.join(tmpHome, ".gg", "goals", "speed");
    await fs.mkdir(goalDir, { recursive: true });
    await fs.writeFile(
      path.join(goalDir, "goal.json"),
      JSON.stringify({
        schemaVersion: 1,
        id: "speed",
        name: "Speed",
        goal: "Make it fast",
        context: [],
        createdAt: "2026-10-11T00:00:00.000Z",
      }),
    );
    const created = await request("POST", "/session", { body: { mode: "code", cwd: goalDir } });
    expect(created.status).toBe(200);
    const session = created.json.sessionId as string;
    // The app also keeps the conversation file, to reopen it after a restart.
    expect(typeof created.json.sessionPath).toBe("string");

    const stream = await openEventStream(session);
    await waitFor(() => stream.types.includes("ready"));
    const ready = stream.frames.find((frame) => frame.type === "ready");
    expect(ready?.data?.goal).toMatchObject({ id: "speed", name: "Speed" });
    // And the questions it can still answer, so stale cards from a dead run close.
    expect(ready?.data?.openAsks).toEqual([]);
    const state = await request("GET", "/state", { session });
    expect(state.json.goal).toMatchObject({ id: "speed", name: "Speed" });
  });

  it("shows the attached project's uncommitted files, not the goal folder's", async () => {
    // Live bug: the goal window read git from its own folder under
    // ~/.gg/goals, so the titlebar never showed what the agent had changed.
    const project = path.join(tmpHome, "site");
    await fs.mkdir(project, { recursive: true });
    execFileSync("git", ["init", "-q"], { cwd: project });
    await fs.writeFile(path.join(project, "a.txt"), "changed by the agent\n");
    await fs.writeFile(path.join(project, "b.txt"), "and this\n");
    const goalDir = path.join(tmpHome, ".gg", "goals", "site-speed");
    await fs.mkdir(goalDir, { recursive: true });
    await fs.writeFile(
      path.join(goalDir, "goal.json"),
      JSON.stringify({
        schemaVersion: 1,
        id: "site-speed",
        name: "Site speed",
        goal: "Make it fast",
        context: [{ path: project, kind: "folder" }],
        createdAt: "2026-10-11T00:00:00.000Z",
      }),
    );
    const created = await request("POST", "/session", { body: { mode: "code", cwd: goalDir } });
    expect(created.status).toBe(200);
    // A busy machine can make the first git read miss its 2 s limit; the
    // sidecar then re-reads in the background, so poll briefly for the result.
    const sessionId = created.json.sessionId as string;
    let state = await request("GET", "/state", { session: sessionId });
    for (let i = 0; i < 40 && state.json.isGitRepo !== true; i++) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      state = await request("GET", "/state", { session: sessionId });
    }
    expect(state.json.isGitRepo).toBe(true);
    expect(state.json.gitDirtyFileCount).toBe(2);
  });
});

describe("two windows on one checkout", () => {
  it("both follow a branch switch made outside the app", async () => {
    // Live bug: windows on the same folder share one checkout, and a switch in
    // one left the other showing (and its agent assuming) the old branch until
    // its own next run ended.
    const repo = path.join(tmpHome, "shared");
    await fs.mkdir(repo, { recursive: true });
    const g = (...args: string[]) =>
      execFileSync(
        "git",
        [
          "-c",
          "user.name=T",
          "-c",
          "user.email=t@example.com",
          "-c",
          "commit.gpgsign=false",
          ...args,
        ],
        { cwd: repo, stdio: "ignore" },
      );
    g("init", "-q", "-b", "main");
    await fs.writeFile(path.join(repo, "a.txt"), "a\n");
    g("add", "-A");
    g("commit", "-q", "-m", "init");
    const a = await request("POST", "/session", { body: { mode: "code", cwd: repo } });
    const b = await request("POST", "/session", { body: { mode: "code", cwd: repo } });
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    const branchOf = async (session: string) =>
      (await request("GET", "/state", { session })).json.gitBranch as string | null;
    const waitFor = async (session: string, branch: string) => {
      for (let i = 0; i < 60; i++) {
        if ((await branchOf(session)) === branch) return branch;
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      return branchOf(session);
    };
    expect(await waitFor(b.json.sessionId as string, "main")).toBe("main");

    g("switch", "-q", "-c", "feature");

    expect(await waitFor(a.json.sessionId as string, "feature")).toBe("feature");
    expect(await waitFor(b.json.sessionId as string, "feature")).toBe("feature");
  }, 30_000);

  it("reopens a conversation in its folder, making no worktree, once the folder moved on", async () => {
    const running = daemon;
    daemon = undefined;
    await new Promise<void>((resolve) => {
      running?.once("close", () => resolve());
      running?.kill("SIGKILL");
    });
    await fs.writeFile(
      path.join(tmpHome, ".gg", "auth.json"),
      JSON.stringify({
        anthropic: {
          accessToken: "fake",
          refreshToken: "fake",
          expiresAt: Date.now() + 86_400_000,
        },
      }),
    );
    await startDaemon();
    const repo = path.join(tmpHome, "keep");
    await fs.mkdir(repo, { recursive: true });
    const g = (...args: string[]) =>
      execFileSync(
        "git",
        [
          "-c",
          "user.name=T",
          "-c",
          "user.email=t@example.com",
          "-c",
          "commit.gpgsign=false",
          ...args,
        ],
        { cwd: repo, encoding: "utf8" },
      );
    g("init", "-q", "-b", "develop");
    await fs.writeFile(path.join(repo, "a.txt"), "a\n");
    g("add", "-A");
    g("commit", "-q", "-m", "init");

    // One window, alone on the folder: the pick switches it in place.
    const a = await request("POST", "/session", { body: { mode: "code", cwd: repo } });
    const conversation = a.json.sessionPath;
    expect(typeof conversation).toBe("string");
    const picked = await request("POST", "/git/branch", {
      session: a.json.sessionId as string,
      body: { branch: "feature/y", create: true },
    });
    expect(picked.json).toMatchObject({ kind: "switched", branch: "feature/y" });
    await request("DELETE", `/session/${a.json.sessionId as string}`);

    // Later the folder is back on develop (a terminal, another project window).
    g("switch", "-q", "develop");

    const resumed = await request("POST", "/session", {
      body: { mode: "code", cwd: repo, sessionPath: conversation },
    });
    expect(resumed.json.error ?? null).toBeNull();
    // Reopening never runs git hooks or a setup install unasked: no worktree.
    expect(resumed.json.cwd).toBe(repo);
    const state = await request("GET", "/state", { session: resumed.json.sessionId as string });
    expect(state.json.gitBranch).toBe("develop");
    expect(g("worktree", "list", "--porcelain").match(/^worktree /gm)).toHaveLength(1);
    expect(existsSync(path.join(tmpHome, ".gg", "worktrees"))).toBe(false);
    // The chat says why, and where to pick the branch, and keeps saying it on restore.
    const history = await request("GET", "/history", { session: resumed.json.sessionId as string });
    expect(JSON.stringify(history.json)).toContain(
      "This conversation was on branch feature/y, but the project folder is on develop now. " +
        "To continue on feature/y, pick it in the Git panel's Branches tab.",
    );
  }, 40_000);

  it("moves only the picking window onto a new branch, in its own worktree", async () => {
    // A branch picked in one window must not move the others on the same folder.
    // Resuming a conversation needs a login, as it does for every real user.
    const running = daemon;
    daemon = undefined;
    await new Promise<void>((resolve) => {
      running?.once("close", () => resolve());
      running?.kill("SIGKILL");
    });
    await fs.writeFile(
      path.join(tmpHome, ".gg", "auth.json"),
      JSON.stringify({
        anthropic: {
          accessToken: "fake",
          refreshToken: "fake",
          expiresAt: Date.now() + 86_400_000,
        },
      }),
    );
    await startDaemon();
    const repo = path.join(tmpHome, "picker");
    await fs.mkdir(repo, { recursive: true });
    const g = (...args: string[]) =>
      execFileSync(
        "git",
        [
          "-c",
          "user.name=T",
          "-c",
          "user.email=t@example.com",
          "-c",
          "commit.gpgsign=false",
          ...args,
        ],
        { cwd: repo, encoding: "utf8" },
      );
    g("init", "-q", "-b", "develop");
    await fs.writeFile(path.join(repo, ".gitignore"), ".env\n");
    await fs.writeFile(path.join(repo, ".env"), "TOKEN=x\n");
    await fs.writeFile(path.join(repo, "a.txt"), "a\n");
    g("add", "-A");
    g("commit", "-q", "-m", "init");
    const a = await request("POST", "/session", { body: { mode: "code", cwd: repo } });
    const b = await request("POST", "/session", { body: { mode: "code", cwd: repo } });
    const sessionA = a.json.sessionId as string;

    const listed = await request("GET", "/git/branches", { session: sessionA });
    expect(listed.status).toBe(200);
    expect(listed.json.current).toBe("develop");
    expect(listed.json.sharedWith).toBe("1 other open GG Coder window");

    const picked = await request("POST", "/git/branch", {
      session: sessionA,
      body: { branch: "feature/x", create: true },
    });
    expect(picked.status).toBe(200);
    expect(picked.json.kind).toBe("moved");
    const tree = picked.json.path as string;
    expect(tree.startsWith(await realpathNative(path.join(tmpHome, ".gg", "worktrees")))).toBe(
      true,
    );
    // The shared folder (and window B on it) stays on its branch.
    expect(g("branch", "--show-current").trim()).toBe("develop");
    expect(
      (await request("GET", "/state", { session: b.json.sessionId as string })).json.gitBranch,
    ).toBe("develop");
    expect(await fs.readFile(path.join(tree, ".env"), "utf8")).toBe("TOKEN=x\n");

    // Home lists the worktree under the project; its folder is a GG one.
    const trees = await request("GET", `/git/worktrees?cwd=${encodeURIComponent(repo)}`, {
      session: sessionA,
    });
    expect(trees.json.worktrees).toEqual([
      expect.objectContaining({ path: tree, branch: "feature/x", managed: true, dirty: 0 }),
    ]);

    // Window A re-opens in the worktree, on the new branch.
    const moved = await request("POST", "/session", {
      body: { mode: "code", cwd: tree, sessionPath: picked.json.sessionPath ?? undefined },
    });
    expect(moved.json.error ?? null).toBeNull();
    const state = await request("GET", "/state", { session: moved.json.sessionId as string });
    expect(state.json.gitBranch).toBe("feature/x");
    // Home opens on the project, not the worktree folder.
    expect(state.json.worktreeOf).toBe(await realpathNative(repo));

    // It can't be removed while a window is open in it; after closing, it can.
    const blocked = await request("POST", "/git/worktrees/remove", {
      session: b.json.sessionId as string,
      body: { cwd: repo, path: tree },
    });
    expect(blocked.status).toBe(409);
    await request("DELETE", `/session/${moved.json.sessionId as string}`);
    const removed = await request("POST", "/git/worktrees/remove", {
      session: b.json.sessionId as string,
      body: { cwd: repo, path: tree },
    });
    expect(removed.json).toEqual({ ok: true });
    expect(existsSync(tree)).toBe(false);
    expect(g("branch", "--list", "feature/x").trim()).toBe("feature/x");

    // "Switch here" moves the shared folder for everyone, on request only.
    const here = await request("POST", "/git/branch", {
      session: b.json.sessionId as string,
      body: { branch: "feature/x", create: false, placement: "here" },
    });
    expect(here.json).toMatchObject({ kind: "switched", branch: "feature/x" });
    expect(g("branch", "--show-current").trim()).toBe("feature/x");
  }, 40_000);
});

describe("returning to Chat from Code", () => {
  beforeEach(async () => {
    const code = await createSession();
    const connected = await request("POST", "/auth/apikey", {
      session: code,
      body: { provider: "anthropic", key: "sk-test-key" },
    });
    expect(connected.status).toBe(200);
  });

  it("restores a specialist without a handoff when the client omits the agent", async () => {
    const cwd = chatWorkspaceDir(tmpProject);
    const root = chatAgentSessionsDir(path.join(tmpHome, ".gg", "sessions"), "research");
    const saved = await new SessionManager(root).create(cwd, "anthropic", "claude-sonnet-5");
    const opened = await request("POST", "/session", {
      body: { mode: "chat", cwd, sessionPath: saved.path },
    });
    expect(opened.status).toBe(200);
    expect(opened.json.sessionPath).toBe(saved.path);
    const session = opened.json.sessionId as string;
    expect((await request("GET", "/state", { session })).json.chatAgent).toBe("research");
  });

  it("reopens General's transcript with the agent it was handed to", async () => {
    const cwd = chatWorkspaceDir(tmpProject);
    const root = chatAgentSessionsDir(path.join(tmpHome, ".gg", "sessions"), "general");
    const timestamp = new Date().toISOString();
    const saved = await new SessionManager(root).create(cwd, "anthropic", "claude-sonnet-5", {
      initialEntries: [
        {
          type: "message",
          id: "m1",
          parentId: null,
          timestamp,
          message: { role: "user", content: "Remember my morning walk" },
        },
        {
          type: "custom",
          id: "handoff",
          parentId: null,
          timestamp,
          kind: APP_MARKER_CUSTOM_KIND,
          data: {
            version: 1,
            kind: "agent_handoff",
            afterMessageCount: 1,
            data: { chatAgent: "therapist" },
          },
        },
      ],
    });

    // The sidebar names the folder's agent; the rail remembers the active one.
    for (const chatAgent of ["general", "therapist"]) {
      const opened = await request("POST", "/session", {
        body: { mode: "chat", cwd, sessionPath: saved.path, chatAgent },
      });
      expect(opened.status).toBe(200);
      expect(opened.json.sessionPath).toBe(saved.path);
      const session = opened.json.sessionId as string;
      expect((await request("GET", "/state", { session })).json.chatAgent).toBe("therapist");
      const history = await request("GET", "/history", { session });
      expect(history.json.history).toContainEqual(
        expect.objectContaining({ role: "user", text: "Remember my morning walk" }),
      );
      await request("DELETE", `/session/${session}?detach=1`);
    }
  });
});

describe("leaving a session while a `!` command runs", () => {
  it("keeps the command going and shows it again on return", async () => {
    // Live bug: an otherwise idle session closed as its window switched away, killing the command.
    const root = path.join(tmpHome, ".gg", "sessions");
    const connected = await request("POST", "/auth/apikey", {
      session: await createSession(),
      body: { provider: "anthropic", key: "sk-test-key" },
    });
    expect(connected.status).toBe(200);
    const saved = await new SessionManager(root).create(tmpProject, "anthropic", "claude-sonnet-5");
    const open = async (): Promise<string> => {
      const opened = await request("POST", "/session", {
        body: { mode: "code", cwd: tmpProject, sessionPath: saved.path },
      });
      expect(opened.status).toBe(200);
      return opened.json.sessionId as string;
    };
    const session = await open();
    await fs.writeFile(
      path.join(tmpProject, "hold.cjs"),
      `require('fs').writeFileSync('shell.pid', String(process.pid));
${keepAliveWhileOwnerLives(daemon!.pid)}`,
    );
    const run = await request("POST", "/shell/run", {
      session,
      body: { id: "sh-1", command: "node hold.cjs", confirmed: true },
    });
    expect(run.status).toBe(202);

    const left = await request("DELETE", `/session/${session}?detach=1`);
    expect(left.json.detached).toBe(true);
    expect(await open()).toBe(session);
    const { json } = await request("GET", "/history", { session });
    expect(json.history).toContainEqual(
      expect.objectContaining({
        shell: expect.objectContaining({ runId: "sh-1", running: expect.anything() }),
      }),
    );
    // A 202 can precede Node starting, and a cancel reply can precede it releasing the Windows cwd.
    const pid = await vi.waitFor(
      async () => {
        const child = Number(await fs.readFile(path.join(tmpProject, "shell.pid"), "utf8"));
        expect(child).toBeGreaterThan(0);
        return child;
      },
      { timeout: 15_000 },
    );
    expect(processIsAlive(pid)).toBe(true);
    const { frames } = await openEventStream(session);
    const stopped = await request("POST", "/shell/cancel", { session, body: { id: "sh-1" } });
    expect(stopped.json.cancelled).toBe(true);
    await waitFor(() =>
      frames.some(
        ({ type, data }) => type === "shell_end" && data?.id === "sh-1" && data.cancelled === true,
      ),
    );
    await waitFor(() => !processIsAlive(pid));
    await request("DELETE", `/session/${session}`);
  });
});

describe("a window whose saved conversation is gone", () => {
  it("opens a fresh session instead of failing", async () => {
    // Live bug: after a restart the app asked to resume a deleted session
    // file; the create failed and the window had no session, so even its
    // goal list said "Couldn't load your goals".
    const gone = path.join(tmpHome, ".gg", "sessions", "deleted", "2026-10-11T00-00-00_gone.jsonl");
    const created = await request("POST", "/session", {
      body: { mode: "code", cwd: tmpProject, sessionPath: gone },
    });
    expect(created.status).toBe(200);
    expect(typeof created.json.sessionId).toBe("string");
    expect(created.json.sessionPath).not.toBe(gone);
  });
});

describe("model choices in one Code project", () => {
  it("reopens a plan-only conversation on the available model when only the API key remains", async () => {
    const root = path.join(tmpHome, ".gg", "sessions");
    const saved = await new SessionManager(root).create(tmpProject, "moonshot", "kimi-for-coding");
    await fs.writeFile(
      path.join(tmpHome, ".gg", "auth.json"),
      JSON.stringify({
        moonshot: { accessToken: "test", refreshToken: "", expiresAt: Date.now() + 3_600_000 },
      }),
    );
    await fs.writeFile(
      path.join(tmpHome, ".gg", "settings.json"),
      JSON.stringify({ defaultProvider: "moonshot", defaultModel: "kimi-k2.7-code" }),
    );
    const opened = await request("POST", "/session", {
      body: { mode: "code", cwd: tmpProject, sessionPath: saved.path },
    });
    expect(opened.status).toBe(200);
    expect(opened.json.sessionPath).toBe(saved.path);
    const session = opened.json.sessionId as string;
    expect((await request("GET", "/state", { session })).json.model).toBe("kimi-k2.7-code");
  });

  it("inherits the last pick only at creation, then restores each session independently", async () => {
    const connected = await request("POST", "/auth/apikey", {
      session: await createSession(),
      body: { provider: "anthropic", key: "sk-test-key" },
    });
    expect(connected.status).toBe(200);
    await fs.writeFile(
      path.join(tmpHome, ".gg", "settings.json"),
      JSON.stringify({
        autoCompact: false,
        defaultProvider: "anthropic",
        defaultModel: "claude-opus-5-6",
        thinkingEnabled: true,
        thinkingLevel: "low",
      }),
    );
    const open = async (sessionPath?: string) => {
      const res = await request("POST", "/session", {
        body: { mode: "code", cwd: tmpProject, sessionPath },
      });
      expect(res.status).toBe(200);
      const session = res.json.sessionId as string;
      const state = async () => (await request("GET", "/state", { session })).json;
      const pick = async (model: string, level: string | null) => {
        expect((await request("POST", "/model", { session, body: { model } })).status).toBe(200);
        await think(level);
      };
      const think = async (level: string | null) => {
        expect((await request("POST", "/thinking", { session, body: { level } })).status).toBe(200);
      };
      expect(typeof res.json.sessionPath).toBe("string");
      return { path: res.json.sessionPath as string, state, pick, think };
    };
    const a = await open();
    const catalog = await request("GET", "/models", { session: await createSession() });
    for (const id of ["claude-opus-5-6", "claude-sonnet-5-6"]) {
      expect(catalog.json.models).toContainEqual(
        expect.objectContaining({ id, requiresThinking: true }),
      );
    }
    const starting = { model: "claude-opus-5-6", thinkingLevel: "low" };
    expect(await a.state()).toMatchObject(starting);
    const first = { model: "claude-sonnet-5-6", thinkingLevel: "high" };
    await a.pick(first.model, first.thinkingLevel);
    const b = await open();
    expect(await b.state()).toMatchObject(first);
    const second = { model: "claude-haiku-5-5", thinkingLevel: null };
    await b.pick(second.model, second.thinkingLevel);
    expect(await a.state()).toMatchObject(first);
    await a.think("medium");
    const c = await open();
    expect(await c.state()).toMatchObject(second);

    const running = daemon!;
    await new Promise<void>((resolve) => {
      running.once("close", () => resolve());
      running.kill("SIGKILL");
    });
    await startDaemon();
    const reopened = await open(a.path);
    expect(await reopened.state()).toMatchObject({ ...first, thinkingLevel: "medium" });
    await reopened.pick(starting.model, starting.thinkingLevel);
    const bAgain = await open(b.path);
    expect(await bAgain.state()).toMatchObject(second);
    // No explicit pick in C: the model it inherited is still its own after a restart.
    const cAgain = await open(c.path);
    expect(await cAgain.state()).toMatchObject(second);
    const fresh = await open();
    expect(await fresh.state()).toMatchObject(starting);
  }, 60_000);
});

describe("a model that spends real money", () => {
  /** Restart the daemon logged in to Anthropic, with fast mode saved as the default. */
  async function restartWithSavedPaidModel(): Promise<void> {
    const running = daemon;
    daemon = undefined;
    if (running && running.exitCode === null && running.signalCode === null) {
      await new Promise<void>((resolve) => {
        running.once("close", () => resolve());
        running.kill("SIGKILL");
      });
    }
    await fs.writeFile(
      path.join(tmpHome, ".gg", "auth.json"),
      JSON.stringify({
        anthropic: {
          accessToken: "sk-ant-api03-test",
          refreshToken: "fake-refresh",
          expiresAt: Date.now() + 86_400_000,
        },
      }),
    );
    await fs.writeFile(
      path.join(tmpHome, ".gg", "settings.json"),
      JSON.stringify({
        autoCompact: false,
        defaultProvider: "anthropic",
        defaultModel: "claude-fable-5-2-fast",
      }),
    );
    await startDaemon();
  }

  it("never restores, follows into, or switches to it without explicit confirmation", async () => {
    await restartWithSavedPaidModel();
    const session = await createSession();

    // A saved paid default boots the standard model instead.
    const boot = await request("GET", "/state", { session });
    expect(boot.json.model).toBe("claude-fable-5-2");

    // Switching without the user's confirmation is refused, and nothing changes.
    const refused = await request("POST", "/model", {
      session,
      body: { model: "claude-fable-5-2-fast" },
    });
    expect(refused.status).toBe(409);
    expect(refused.json.requiresPaidConfirmation).toBe(true);
    expect((await request("GET", "/state", { session })).json.model).toBe("claude-fable-5-2");

    // With confirmation it switches, but only this session: Ken stays on the
    // standard model and the saved default is never the paid tier.
    const confirmed = await request("POST", "/model", {
      session,
      body: { model: "claude-fable-5-2-fast", confirmPaid: true },
    });
    expect(confirmed.status).toBe(200);
    const after = await request("GET", "/state", { session });
    expect(after.json.model).toBe("claude-fable-5-2-fast");
    expect(after.json.kenModel).toBe("claude-fable-5-2");
    const saved = JSON.parse(
      await fs.readFile(path.join(tmpHome, ".gg", "settings.json"), "utf-8"),
    ) as { defaultModel?: string };
    expect(saved.defaultModel).toBe("claude-fable-5-2");

    // Ken can't be pinned to it either.
    const kenPin = await request("POST", "/ken/model", {
      session,
      body: { model: "claude-fable-5-2-fast" },
    });
    expect(kenPin.status).toBe(400);
    await request("DELETE", `/session/${session}`);
    const resumed = await request("POST", "/session", {
      body: { mode: "code", cwd: tmpProject, sessionPath: after.json.sessionPath },
    });
    expect(resumed.json.sessionPath).toBe(after.json.sessionPath);
    const state = await request("GET", "/state", { session: resumed.json.sessionId as string });
    expect(state.json.model).toBe("claude-fable-5-2");
  }, 120_000);
});

describe("connecting a provider", () => {
  it("refreshes models in every window, not just the one that connected", async () => {
    const windowA = await createSession();
    const windowB = await createSession();
    const streamA = await openEventStream(windowA);
    const streamB = await openEventStream(windowB);

    // Logged out: no cloud provider's models are offered yet. Local providers
    // (Ollama, LM Studio) need no auth and may already be running on this
    // machine, so exclude them — the assertion is about auth-gated models only.
    const before = await request("GET", "/models", { session: windowA });
    const beforeCloud = (before.json.models as { local?: boolean }[]).filter((m) => !m.local);
    expect(beforeCloud).toEqual([]);

    // Connect a provider from window A only.
    const connect = await request("POST", "/auth/apikey", {
      session: windowA,
      body: { provider: "xai", key: "sk-test-key" },
    });
    expect(connect.status).toBe(200);

    // Both windows must be told, because ~/.gg/auth.json is shared. Without the
    // fan-out, window B's picker stayed stale until the session was reopened.
    await waitFor(() => streamA.types.includes("models_change"));
    await waitFor(() => streamB.types.includes("models_change"));

    // And the refetch each window now performs actually returns the new models.
    const after = await request("GET", "/models", { session: windowB });
    const cloudModels = (after.json.models as { provider: string; local?: boolean }[]).filter(
      (m) => !m.local,
    );
    expect(cloudModels.length).toBeGreaterThan(0);
    expect(cloudModels.every((m) => m.provider === "xai")).toBe(true);
  }, 90_000);

  it("closes the login modal in every window via auth_done", async () => {
    const windowA = await createSession();
    const windowB = await createSession();
    const streamA = await openEventStream(windowA);
    const streamB = await openEventStream(windowB);

    await request("POST", "/auth/apikey", {
      session: windowA,
      body: { provider: "xai", key: "sk-test-key" },
    });

    // auth_done closes the modal; auth_change refreshes the connection dots.
    // A second window sitting on the login screen needs both.
    await waitFor(() => streamA.types.includes("auth_done"));
    await waitFor(() => streamB.types.includes("auth_done"));
    await waitFor(() => streamA.types.includes("auth_change"));
    await waitFor(() => streamB.types.includes("auth_change"));
  }, 90_000);
});

describe("OAuth login across windows", () => {
  /** Park a Continue with ChatGPT flow at its "paste the callback" step in one window. */
  async function startParkedLogin(session: string): Promise<{ types: string[] }> {
    const stream = await openEventStream(session);
    const started = await request("POST", "/auth/oauth/start", {
      session,
      body: { provider: "openai" },
    });
    expect(started.status).toBe(202);
    // The flow opens a browser URL, then blocks on the pasted code.
    await waitFor(() => stream.types.includes("auth_need_code"));
    return stream;
  }

  it("keeps login progress in the window that started it", async () => {
    const windowA = await createSession();
    const windowB = await createSession();
    const streamB = await openEventStream(windowB);
    const streamA = await startParkedLogin(windowA);

    expect(streamA.types).toContain("auth_url");
    expect(streamA.types).toContain("auth_need_code");
    // Window B never pressed Connect — opening its browser or prompting it for
    // a code it does not have would be nonsense. Progress stays scoped.
    expect(streamB.types).not.toContain("auth_url");
    expect(streamB.types).not.toContain("auth_need_code");
  }, 90_000);

  it("refuses a second window's login for the same provider", async () => {
    const windowA = await createSession();
    const windowB = await createSession();
    await startParkedLogin(windowA);

    // Two flows for one provider means two browser tabs and two token
    // exchanges racing to write the same auth.json entry. The per-session
    // guard cannot see across windows; the daemon-wide one must.
    const second = await request("POST", "/auth/oauth/start", {
      session: windowB,
      body: { provider: "openai" },
    });
    expect(second.status).toBe(409);
    expect(String(second.json.error)).toContain("another window");
  }, 90_000);

  it("refuses a sign-in for a provider that connects with a key only", async () => {
    const windowA = await createSession();
    // xAI offers SuperGrok / X Premium only in partner apps: an API key is the way in.
    const other = await request("POST", "/auth/oauth/start", {
      session: windowA,
      body: { provider: "xai" },
    });
    expect(other.status).toBe(400);
  }, 90_000);

  it("reports a failed login only to the window that attempted it", async () => {
    const windowA = await createSession();
    const windowB = await createSession();
    const streamB = await openEventStream(windowB);
    const streamA = await startParkedLogin(windowA);

    // A callback from another attempt fails the state check locally — no network needed.
    const sent = await request("POST", "/auth/oauth/code", {
      session: windowA,
      body: { code: "http://127.0.0.1:1455/auth/callback?code=bogus&state=mismatch" },
    });
    expect(sent.status).toBe(200);
    await waitFor(() => streamA.types.includes("auth_error"));

    // Window B attempted nothing, so it has no failure to report. Its modal
    // correctly still offers to connect.
    expect(streamB.types).not.toContain("auth_error");
  }, 90_000);

  it("frees the provider again after a failed login", async () => {
    const windowA = await createSession();
    const windowB = await createSession();
    const streamA = await startParkedLogin(windowA);

    await request("POST", "/auth/oauth/code", {
      session: windowA,
      body: { code: "http://127.0.0.1:1455/auth/callback?code=bogus&state=mismatch" },
    });
    await waitFor(() => streamA.types.includes("auth_error"));

    // A failed attempt must release the daemon-wide guard, or the provider
    // would be permanently unloggable until the app restarts.
    const retry = await request("POST", "/auth/oauth/start", {
      session: windowB,
      body: { provider: "openai" },
    });
    expect(retry.status).toBe(202);
  }, 90_000);
});

/**
 * OpenAI takes the ChatGPT plan sign-in AND an API key: two independent
 * credentials. The app renders a per-method comparison and per-method
 * disconnect from this payload, so a single "connected" bit is not enough.
 */
describe("dual-auth providers (OAuth + API key)", () => {
  async function providerStatus(session: string, value: string): Promise<Record<string, unknown>> {
    const res = await request("GET", "/auth/status", { session });
    expect(res.status).toBe(200);
    const providers = res.json.providers as Record<string, unknown>[];
    const found = providers.find((p) => p.value === value);
    expect(found).toBeDefined();
    return found!;
  }

  it("offers OpenAI both methods, with guidance and the priority rule", async () => {
    const session = await createSession();
    const openai = await providerStatus(session, "openai");

    expect(openai.methods).toEqual(["oauth", "apikey"]);
    expect(openai.connected).toBe(false);
    expect(openai.connectedMethods).toEqual([]);
    // The UI cannot invent this copy — the choice changes what the user is billed.
    const guidance = openai.methodGuidance as { method: string; label: string }[];
    expect(guidance.map((g) => g.label)).toEqual(["Continue with ChatGPT", "OpenAI API key"]);
    expect(String(openai.priorityNote)).toMatch(/first/i);
    // Grok is key-only now.
    expect((await providerStatus(session, "xai")).methods).toEqual(["apikey"]);
  }, 90_000);

  it("reports which method is connected and which one requests will use", async () => {
    const session = await createSession();
    await request("POST", "/auth/apikey", {
      session,
      body: { provider: "openai", key: "sk-test-key" },
    });

    const openai = await providerStatus(session, "openai");
    expect(openai.connected).toBe(true);
    // Key only: it is both connected and active, and the plan is still on offer.
    expect(openai.connectedMethods).toEqual(["apikey"]);
    expect(openai.activeMethod).toBe("apikey");
    expect(openai.oauthExhaustedUntil).toBeUndefined();
  }, 90_000);

  it("disconnects one method without dropping the other", async () => {
    const session = await createSession();
    // Write both credentials directly: a sign-in needs a real browser, and
    // what matters here is the two-credential state the app has to manage.
    await fs.writeFile(
      path.join(tmpHome, ".gg", "auth.json"),
      JSON.stringify({
        openai: { accessToken: "key", refreshToken: "", expiresAt: Date.now() + 1_000_000 },
        "openai-chatgpt": {
          accessToken: "plan",
          refreshToken: "r",
          expiresAt: Date.now() + 1_000_000,
          accountId: "user-sub",
          clientId: "oaiapp_test",
          baseUrl: "https://api.openai.com/v1",
        },
      }),
    );

    const both = await providerStatus(session, "openai");
    expect(both.connectedMethods).toEqual(["oauth", "apikey"]);
    // Both on file → the plan is what actually gets used.
    expect(both.activeMethod).toBe("oauth");

    // Dropping a spent API key must not sign the user out of the plan.
    const out = await request("POST", "/auth/logout", {
      session,
      body: { provider: "openai", method: "apikey" },
    });
    expect(out.status).toBe(200);

    const after = await providerStatus(session, "openai");
    expect(after.connectedMethods).toEqual(["oauth"]);
    expect(after.connected).toBe(true);
  }, 90_000);

  it("asks to reconnect a retired sign-in and never counts it as a key", async () => {
    const session = await createSession();
    await fs.writeFile(
      path.join(tmpHome, ".gg", "auth.json"),
      JSON.stringify({
        openai: {
          accessToken: "codex",
          refreshToken: "r",
          expiresAt: Date.now() + 1_000_000,
          accountId: "acct",
        },
        gemini: { accessToken: "oauth", refreshToken: "r", expiresAt: Date.now() + 1_000_000 },
        "gemini-api": { accessToken: "k", refreshToken: "", expiresAt: Date.now() + 1_000_000 },
      }),
    );
    const openai = await providerStatus(session, "openai");
    expect(openai.connected).toBe(false);
    expect(openai.connectedMethods).toEqual([]);
    expect(String(openai.reauthMessage)).toMatch(/Continue with ChatGPT/);

    // Gemini is listed again, on its AI Studio key.
    const gemini = await providerStatus(session, "gemini");
    expect(gemini.methods).toEqual(["apikey"]);
    expect(gemini.connectedMethods).toEqual(["apikey"]);
    expect(String(gemini.reauthMessage)).toMatch(/Gemini API key/);

    // Dismissing removes only the retired entry.
    await request("POST", "/auth/logout", {
      session,
      body: { provider: "gemini", method: "legacy" },
    });
    const saved = JSON.parse(await fs.readFile(path.join(tmpHome, ".gg", "auth.json"), "utf-8"));
    expect(saved.gemini).toBeUndefined();
    expect(saved["gemini-api"]).toBeDefined();
  }, 90_000);

  it("marks models the connected keys can't run, with the key they need", async () => {
    const session = await createSession();
    const key = (accessToken: string) => ({
      accessToken,
      refreshToken: "",
      expiresAt: Date.now() + 1_000_000,
    });
    await fs.writeFile(
      path.join(tmpHome, ".gg", "auth.json"),
      JSON.stringify({
        moonshot: key("sk-moonshot"),
        xiaomi: { ...key("tp-key"), baseUrl: "https://token-plan-sgp.xiaomimimo.com/v1" },
      }),
    );
    const res = await request("GET", "/models", { session });
    const models = res.json.models as { id: string; unavailable?: string }[];
    const reason = (id: string) => models.find((m) => m.id === id)?.unavailable;
    // K2.8 Preview is served on the Kimi Code plan endpoint only.
    expect(reason("kimi-for-coding")).toBe("Needs a Kimi Code plan key");
    // UltraSpeed runs on the Token Plan too, so a plan key is enough.
    expect(reason("mimo-v2.6-pro-ultraspeed")).toBeUndefined();
    // Models any connected key runs carry no reason.
    expect(reason("kimi-k3")).toBeUndefined();
    expect(reason("mimo-v2.6-flash")).toBeUndefined();
  }, 90_000);

  it("counts a stale Ollama credential only while Ollama serves models", async () => {
    const session = await createSession();
    await fs.writeFile(
      path.join(tmpHome, ".gg", "auth.json"),
      JSON.stringify({
        "local:ollama": {
          accessToken: "local",
          refreshToken: "",
          expiresAt: Date.now() + 1_000_000,
          baseUrl: "http://127.0.0.1:11434/v1",
        },
      }),
    );
    // Holds whether or not this machine happens to be running Ollama.
    const local = await request("POST", "/local/scan", { session });
    const ollama = (
      local.json.endpoints as { id: string; reachable: boolean; models: unknown[] }[]
    ).find((e) => e.id === "ollama");
    const status = await request("GET", "/auth/status", { session });
    expect(status.json.localConnected).toBe(Boolean(ollama?.reachable && ollama.models.length));
  }, 90_000);

  it("counts a user-added local endpoint as connected without listing it as a tile", async () => {
    const session = await createSession();
    const added = await request("POST", "/local/endpoints", {
      session,
      body: { baseUrl: "http://127.0.0.1:9/v1", label: "Offline GW", apiKey: "sk-gateway" },
    });
    expect(added.status).toBe(200);
    const status = await request("GET", "/auth/status", { session });
    expect(status.status).toBe(200);
    expect(status.json.localConnected).toBe(true);
    const providers = status.json.providers as { value: string; connected: boolean }[];
    expect(providers.map((p) => p.value)).not.toContain("local");
    expect(providers.some((p) => p.connected)).toBe(false);
  }, 90_000);
});

describe("saved local model across restarts", () => {
  it("restores a local-only user's saved model once discovery finds it", async () => {
    const gateway = http.createServer((req, res) => {
      res.writeHead(req.url === "/v1/models" ? 200 : 404, { "content-type": "application/json" });
      res.end(req.url === "/v1/models" ? JSON.stringify({ data: [{ id: "free-model" }] }) : "{}");
    });
    await new Promise<void>((resolve) => gateway.listen(0, "127.0.0.1", resolve));
    const gatewayPort = (gateway.address() as { port: number }).port;
    try {
      let session = await createSession();
      const added = await request("POST", "/local/endpoints", {
        session,
        body: { baseUrl: `http://127.0.0.1:${gatewayPort}/v1`, label: "GW" },
      });
      expect(added.status).toBe(200);
      const saved = `local/${(added.json.endpoint as { id: string }).id}/free-model`;
      expect((await request("POST", "/model", { session, body: { model: saved } })).status).toBe(
        200,
      );

      const running = daemon!;
      await new Promise<void>((resolve) => {
        running.once("close", () => resolve());
        running.kill("SIGKILL");
      });
      await startDaemon();
      session = await createSession();

      // Boot picks a model before discovery; the saved one returns after the scan.
      let model = "";
      for (const deadline = Date.now() + 15_000; model !== saved && Date.now() < deadline;) {
        model = String((await request("GET", "/state", { session })).json.model);
        if (model !== saved) await new Promise((r) => setTimeout(r, 100));
      }
      expect(model).toBe(saved);
    } finally {
      await new Promise<void>((resolve) => gateway.close(() => resolve()));
    }
  }, 90_000);
});

describe("starting a goal by typing", () => {
  it("starts a briefing goal when the user types to start it, not when they ask (#133)", async () => {
    const session = await createSession();
    const created = await request("POST", "/goals", {
      session,
      body: { name: "Typed start", goal: "Write hello.txt", context: [tmpProject] },
    });
    expect(created.status).toBe(200);
    const goalDir = path.join(tmpHome, ".gg", "goals", (created.json.goal as { id: string }).id);
    const opened = await request("POST", "/session", { body: { mode: "code", cwd: goalDir } });
    const goalSession = opened.json.sessionId as string;
    const startedAt = async (): Promise<unknown> =>
      (
        JSON.parse(await fs.readFile(path.join(goalDir, "goal.json"), "utf8")) as {
          startedAt?: unknown;
        }
      ).startedAt;

    await request("POST", "/prompt", {
      session: goalSession,
      body: { text: "Should we start the goal now?" },
    });
    expect(await startedAt()).toBeUndefined();

    await request("POST", "/prompt", {
      session: goalSession,
      body: { text: "Start the goal now" },
    });
    expect(typeof (await startedAt())).toBe("string");
  }, 90_000);
});

describe("a new window after picking a local model", () => {
  it("opens on the saved local model in a folder it has never seen (#133)", async () => {
    const gateway = http.createServer((req, res) => {
      res.writeHead(req.url === "/v1/models" ? 200 : 404, { "content-type": "application/json" });
      res.end(req.url === "/v1/models" ? JSON.stringify({ data: [{ id: "free-model" }] }) : "{}");
    });
    await new Promise<void>((resolve) => gateway.listen(0, "127.0.0.1", resolve));
    const gatewayPort = (gateway.address() as { port: number }).port;
    const otherFolder = await fs.mkdtemp(path.join(os.tmpdir(), "gg-other-folder-"));
    extraDirs.push(otherFolder);
    try {
      let session = await createSession();
      const added = await request("POST", "/local/endpoints", {
        session,
        body: { baseUrl: `http://127.0.0.1:${gatewayPort}/v1`, label: "GW" },
      });
      const saved = `local/${(added.json.endpoint as { id: string }).id}/free-model`;
      expect((await request("POST", "/model", { session, body: { model: saved } })).status).toBe(
        200,
      );

      const running = daemon!;
      await new Promise<void>((resolve) => {
        running.once("close", () => resolve());
        running.kill("SIGKILL");
      });
      await startDaemon();
      // A goal window, or any project opened for the first time, has no per-folder pick.
      const opened = await request("POST", "/session", {
        body: { mode: "code", cwd: otherFolder },
      });
      expect(opened.status).toBe(200);
      session = opened.json.sessionId as string;

      let model = "";
      for (const deadline = Date.now() + 15_000; model !== saved && Date.now() < deadline;) {
        model = String((await request("GET", "/state", { session })).json.model);
        if (model !== saved) await new Promise((r) => setTimeout(r, 100));
      }
      expect(model).toBe(saved);
    } finally {
      await new Promise<void>((resolve) => gateway.close(() => resolve()));
    }
  }, 90_000);
});

describe("a run started right at boot", () => {
  it("waits for the saved local model instead of running on the fallback (#133)", async () => {
    const chatModels: string[] = [];
    let slowModels = false;
    const gateway = http.createServer((req, res) => {
      if (req.url === "/v1/models") {
        // Slower than the prompt below, like a goal's kickoff beating the scan.
        setTimeout(
          () => {
            res.writeHead(200, { "content-type": "application/json" });
            res.end(JSON.stringify({ data: [{ id: "free-model" }] }));
          },
          slowModels ? 700 : 0,
        );
        return;
      }
      if (req.url === "/v1/chat/completions") {
        let body = "";
        req.on("data", (chunk: Buffer) => (body += chunk.toString()));
        req.on("end", () => {
          chatModels.push(String((JSON.parse(body) as { model?: unknown }).model));
          res.writeHead(200, { "content-type": "text/event-stream" });
          const chunk = (d: unknown): void => void res.write(`data: ${JSON.stringify(d)}\n\n`);
          chunk({ id: "x", choices: [{ index: 0, delta: { role: "assistant", content: "ok" } }] });
          chunk({ id: "x", choices: [{ index: 0, delta: {}, finish_reason: "stop" }] });
          res.end("data: [DONE]\n\n");
        });
        return;
      }
      res.writeHead(404).end("{}");
    });
    await new Promise<void>((resolve) => gateway.listen(0, "127.0.0.1", resolve));
    const gatewayPort = (gateway.address() as { port: number }).port;
    try {
      let session = await createSession();
      const added = await request("POST", "/local/endpoints", {
        session,
        body: { baseUrl: `http://127.0.0.1:${gatewayPort}/v1`, label: "GW" },
      });
      const saved = `local/${(added.json.endpoint as { id: string }).id}/free-model`;
      expect((await request("POST", "/model", { session, body: { model: saved } })).status).toBe(
        200,
      );

      const running = daemon!;
      await new Promise<void>((resolve) => {
        running.once("close", () => resolve());
        running.kill("SIGKILL");
      });
      slowModels = true;
      await startDaemon();
      session = await createSession();
      expect((await request("POST", "/prompt", { session, body: { text: "hi" } })).status).toBe(
        202,
      );

      for (const deadline = Date.now() + 15_000; chatModels.length === 0;) {
        if (Date.now() > deadline) throw new Error("the prompt never reached the local model");
        await new Promise((r) => setTimeout(r, 100));
      }
      expect(chatModels[0]).toBe("free-model");
    } finally {
      await new Promise<void>((resolve) => gateway.close(() => resolve()));
    }
  }, 90_000);
});
