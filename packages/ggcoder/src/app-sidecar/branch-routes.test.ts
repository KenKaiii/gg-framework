import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleBranchRoutes, type BranchRouteContext } from "./branch-routes.js";

let root: string;
let server: http.Server;
let busy = false;
const writeCommitMessage = vi.fn<BranchRouteContext["writeCommitMessage"]>();
const onShipped = vi.fn();

function git(dir: string, ...args: string[]): void {
  execFileSync("git", args, { cwd: dir, stdio: "ignore" });
}

async function call(url: string, body?: unknown): Promise<{ status: number; json: unknown }> {
  const { port } = server.address() as AddressInfo;
  const res = await fetch(`http://127.0.0.1:${port}${url}`, {
    method: body === undefined ? "GET" : "POST",
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: await res.json() };
}

beforeEach(async () => {
  root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "gg-ship-routes-")));
  const config = path.join(root, "gitconfig");
  fs.writeFileSync(
    config,
    "[user]\n\tname = T\n\temail = t@example.com\n[commit]\n\tgpgsign = false\n",
  );
  vi.stubEnv("GIT_CONFIG_GLOBAL", config);
  vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1");
  const repo = path.join(root, "app");
  fs.mkdirSync(repo);
  git(repo, "init", "-q", "-b", "main");
  fs.writeFileSync(path.join(repo, "a.txt"), "a\n");
  git(repo, "add", "-A");
  git(repo, "commit", "-q", "-m", "init");
  fs.writeFileSync(path.join(repo, "a.txt"), "b\n");
  busy = false;
  writeCommitMessage.mockReset();
  onShipped.mockReset();
  const ctx = {
    gitDir: () => repo,
    isBusy: () => busy,
    canMove: () => true,
    sessionPath: () => null,
    recordCheckout: async () => {},
    queueSetup: async () => {},
    othersBusyIn: () => Promise.resolve(false),
    sharedWith: () => Promise.resolve(null),
    worktreesRoot: path.join(root, "worktrees"),
    writeCommitMessage,
    onShipped,
  } as unknown as BranchRouteContext;
  server = http.createServer((req, res) => {
    handleBranchRoutes(ctx, req, res, req.url ?? "", req.method ?? "GET");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
  vi.unstubAllEnvs();
  fs.rmSync(root, { recursive: true, force: true });
});

describe("returning after a merge", () => {
  it("keeps the default branch in the picker even outside the 200 most recent refs", async () => {
    const repo = path.join(root, "app");
    git(repo, "switch", "-c", "feature");
    git(repo, "branch", "trunk");
    git(repo, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/trunk");
    git(repo, "update-ref", "refs/remotes/origin/trunk", "HEAD");
    const oid = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repo, encoding: "utf8" }).trim();
    execFileSync("git", ["update-ref", "--stdin"], {
      cwd: repo,
      input: Array.from({ length: 201 }, (_, i) => `create refs/heads/a${i} ${oid}\n`).join(""),
    });
    const { json } = await call("/git/branches");
    expect(json).toMatchObject({
      branches: expect.arrayContaining([
        expect.objectContaining({ name: "trunk", current: false }),
      ]),
    });
  });

  it("rejects a change from switching here or creating a worktree to opening an existing one", async () => {
    const repo = path.join(root, "app");
    git(repo, "switch", "-c", "feature");
    fs.writeFileSync(path.join(repo, "a.txt"), "a\n");
    git(repo, "worktree", "add", path.join(root, "other"), "main");
    for (const placement of ["clean", "separate"]) {
      const result = await call("/git/branch", { branch: "main", placement });
      expect(result.status).toBe(409);
      expect(result.json).toMatchObject({ error: expect.stringContaining("another worktree") });
    }
  });

  it("never carries edits or creates a missing worktree without asking", async () => {
    const repo = path.join(root, "app");
    git(repo, "switch", "-c", "feature");
    const request = { branch: "main", create: false };
    for (const placement of ["clean", "existing"]) {
      expect((await call("/git/branch", { ...request, placement })).status).toBe(409);
      expect(fs.existsSync(path.join(root, "worktrees"))).toBe(false);
    }
    const result = await call("/git/branch", { ...request, placement: "separate" });
    expect(result.json).toMatchObject({ kind: "moved", branch: "main" });
    const tree = (result.json as { path: string }).path;
    expect(fs.readFileSync(path.join(tree, "a.txt"), "utf8")).toBe("a\n");
    expect(fs.readFileSync(path.join(repo, "a.txt"), "utf8")).toBe("b\n");
    expect(
      execFileSync("git", ["branch", "--show-current"], { cwd: repo, encoding: "utf8" }).trim(),
    ).toBe("feature");
    expect((await call("/git/branch", { ...request, placement: "existing" })).json).toMatchObject({
      kind: "moved",
      path: tree,
    });
  });
});

describe("ship routes", () => {
  it("reports a local commit for a repo without a remote, locked while the agent works", async () => {
    busy = true;
    const { json } = await call("/git/ship");
    expect(json).toMatchObject({
      action: { kind: "commit", label: "Commit to main" },
      locked: expect.stringContaining("agent finishes"),
    });
    const refused = await call("/git/ship", { kind: "commit", message: "Change a" });
    expect(refused.status).toBe(409);
    expect(onShipped).not.toHaveBeenCalled();
  });

  it("commits and tells the agent", async () => {
    const { json } = await call("/git/ship", { kind: "commit", message: "Change a" });
    expect(json).toMatchObject({ ok: true, result: { kind: "commit", pushed: false } });
    expect(onShipped).toHaveBeenCalledWith(expect.stringContaining('("Change a")'));
  });

  it("refuses an action that no longer matches the repo", async () => {
    const { status } = await call("/git/ship", { kind: "push", message: "" });
    expect(status).toBe(409);
  });

  it("falls back to a plain message when the model fails", async () => {
    writeCommitMessage.mockRejectedValueOnce(new Error("no credentials"));
    expect((await call("/git/ship/message", {})).json).toEqual({
      subject: "Update 1 file",
      body: "",
      generated: false,
    });
    writeCommitMessage.mockResolvedValueOnce({ subject: "Change a", body: "Why." });
    expect((await call("/git/ship/message", {})).json).toEqual({
      subject: "Change a",
      body: "Why.",
      generated: true,
    });
    expect(writeCommitMessage.mock.calls[1]?.[0]).toContain("a.txt");
  });
});

describe("pr status route", () => {
  it("refuses anything but a GitHub pull request link", async () => {
    const res = await call(
      `/pr-status?url=${encodeURIComponent("https://example.com/a/b/pull/1")}`,
    );
    expect(res.status).toBe(400);
  });
});
