import { execFileSync } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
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
const expected = { branch: "main", target: "main", upstream: null };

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

async function reviewed() {
  git(path.join(root, "app"), "add", "a.txt");
  const preview = await call("/git/review", { scope: "staged", paths: ["a.txt"] });
  expect(preview.status).toBe(200);
  return (preview.json as { selection: unknown }).selection;
}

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

  it("refuses to prepare a commit using a redirected index", async () => {
    const dir = path.join(root, "app");
    const index = path.join(dir, ".git", "index");
    const other = path.join(root, "other-index");
    fs.copyFileSync(index, other);
    git(dir, "add", "a.txt");
    const staged = fs.readFileSync(index);
    vi.stubEnv("GIT_INDEX_FILE", other);
    const result = await call("/git/review", { scope: "commit" });
    expect(result.status).toBe(409);
    expect(result.json).toMatchObject({ error: expect.stringContaining("storage overrides") });
    expect(fs.readFileSync(index)).toEqual(staged);
  });

  it("refuses a fresh snapshot under a stale branch or target label", async () => {
    const dir = path.join(root, "app");
    git(dir, "switch", "-c", "another");
    const { selection } = (await call("/git/review", { scope: "commit" })).json as {
      selection: unknown;
    };
    for (const destination of [
      expected,
      { ...expected, branch: "another" },
      { ...expected, target: "another" },
    ]) {
      const result = await call("/git/ship", {
        kind: "commit",
        message: "Update",
        expected: destination,
        selection,
      });
      expect(result.status).toBe(409);
      expect(result.json).toMatchObject({ error: expect.stringContaining("project changed") });
    }
    expect(onShipped).not.toHaveBeenCalled();
  });

  it("retains the prepared index if publishing it fails after the commit", async () => {
    const dir = path.join(root, "app");
    const { selection } = (await call("/git/review", { scope: "commit" })).json as {
      selection: unknown;
    };
    const rename = vi
      .spyOn(fsp, "rename")
      .mockRejectedValue(Object.assign(new Error("busy"), { code: "EBUSY" }));
    try {
      const result = await call("/git/ship", {
        kind: "commit",
        message: "Update",
        expected,
        selection,
      });
      expect(result.json).toMatchObject({
        ok: false,
        detail: expect.stringContaining("index.lock"),
      });
      expect(rename).toHaveBeenCalledTimes(process.platform === "win32" ? 10 : 1);
    } finally {
      rename.mockRestore();
    }
    const index = path.join(dir, ".git", "index");
    fs.renameSync(`${index}.lock`, index);
    expect(execFileSync("git", ["status", "--porcelain"], { cwd: dir, encoding: "utf8" })).toBe("");
  });

  it("checks the entire patch for redactions before falling back to file names", async () => {
    const large = path.join(root, "app", "large.txt");
    fs.writeFileSync(large, "example ".repeat(1050000));
    const summary = await call("/git/review", { scope: "commit" });
    expect(summary.json).toMatchObject({ commitPatch: null });
    vi.stubEnv("GG_TEST_SECRET", "example-value-for-tests");
    fs.appendFileSync(large, "example-value-for-tests\n");
    const refused = await call("/git/review", { scope: "commit" });
    expect(refused.status).toBe(409);
    expect(refused.json).toMatchObject({ error: expect.stringContaining("redacted content") });
  });

  it("prepares all unstaged changes without staging on open and commits exactly that tree", async () => {
    const dir = path.join(root, "app");
    const read = (...args: string[]) => execFileSync("git", args, { cwd: dir, encoding: "utf8" });
    fs.writeFileSync(path.join(dir, "new.txt"), "new content\n");
    fs.appendFileSync(path.join(dir, ".git/info/exclude"), "\nignored.txt\n");
    fs.writeFileSync(path.join(dir, "ignored.txt"), "ignored\n");
    const prepared = await call("/git/review", { scope: "commit" });
    expect(prepared.status).toBe(200);
    const { selection } = prepared.json as { selection: { worktree: string; paths: string[] } };
    expect(selection.paths).toEqual(["a.txt", "new.txt"]);
    expect(selection.worktree).toMatch(/^[a-f0-9]{40,64}$/);
    const { checkedReview, selectionOf } = await import("./review-routes.js");
    expect((await checkedReview(dir, "", selectionOf(selection))).selection).toEqual(selection);
    expect(read("diff", "--cached")).toBe("");
    writeCommitMessage.mockResolvedValueOnce({ subject: "Update", body: "" });
    expect((await call("/git/ship/message", { selection })).status).toBe(200);
    expect(writeCommitMessage.mock.calls[0]?.[0]).toContain("+new content");
    expect(writeCommitMessage.mock.calls[0]?.[0]).not.toContain("ignored.txt");
    const request = { kind: "commit", message: "Update", expected, selection };
    fs.writeFileSync(path.join(dir, "new.txt"), "different\n");
    expect((await call("/git/ship", request)).status).toBe(409);
    expect(read("diff", "--cached")).toBe("");
    fs.writeFileSync(path.join(dir, "new.txt"), "new content\n");
    expect((await call("/git/review", { scope: "commit" })).json).toEqual(prepared.json);
    expect((await call("/git/ship", request)).json).toMatchObject({ ok: true });
    expect(read("rev-parse", "HEAD^{tree}").trim()).toBe(selection.worktree);
    expect(read("status", "--porcelain")).toBe("");
    expect(onShipped).toHaveBeenCalledWith(expect.stringContaining("committed all changes"));
  });

  it("commits more than a preview page of files without a selection step", async () => {
    const dir = path.join(root, "app");
    for (let i = 0; i < 101; i++) fs.writeFileSync(path.join(dir, `new-${i}.txt`), `change ${i}\n`);
    fs.writeFileSync(path.join(dir, "large.txt"), "content".repeat(80000));
    const { json } = await call("/git/review", { scope: "commit" });
    const { selection, commitPatch } = json as {
      selection: { paths: string[] };
      commitPatch: string | null;
    };
    expect(selection.paths).toHaveLength(103);
    expect(commitPatch).toBeNull();
    expect(
      (await call("/git/ship", { kind: "commit", message: "Bulk update", expected, selection }))
        .json,
    ).toMatchObject({ ok: true });
    expect(execFileSync("git", ["status", "--porcelain"], { cwd: dir, encoding: "utf8" })).toBe("");
  });

  it("respects existing partial staging instead of including the remaining edits", async () => {
    const dir = path.join(root, "app");
    git(dir, "add", "a.txt");
    fs.writeFileSync(path.join(dir, "a.txt"), "later\n");
    const { json } = await call("/git/review", { scope: "commit" });
    const { selection } = json as { selection: { worktree?: string } };
    expect(selection.worktree).toBeUndefined();
    expect(
      (await call("/git/ship", { kind: "commit", message: "Stage", expected, selection })).json,
    ).toMatchObject({ ok: true });
    expect(execFileSync("git", ["show", "HEAD:a.txt"], { cwd: dir, encoding: "utf8" })).toBe("b\n");
    expect(fs.readFileSync(path.join(dir, "a.txt"), "utf8")).toBe("later\n");
  });

  it("commits and tells the agent", async () => {
    expect(
      (await call("/git/ship", { kind: "commit", message: "unreviewed", expected })).status,
    ).toBe(409);
    const { json } = await call("/git/ship", {
      kind: "commit",
      message: "Change a",
      expected,
      selection: await reviewed(),
    });
    expect(json).toMatchObject({ ok: true, result: { kind: "commit", pushed: false } });
    expect(onShipped).toHaveBeenCalledWith(expect.stringContaining('("Change a")'));
    expect(onShipped).toHaveBeenCalledWith(expect.stringContaining("selected staged changes"));
  });

  it("refuses an action that no longer matches the repo", async () => {
    const { status } = await call("/git/ship", { kind: "push", message: "" });
    expect(status).toBe(409);
  });

  it("falls back to a plain message when the model fails", async () => {
    writeCommitMessage.mockRejectedValueOnce(new Error("no credentials"));
    expect((await call("/git/ship/message", { selection: await reviewed() })).json).toEqual({
      subject: "Update 1 file",
      body: "",
      generated: false,
    });
    writeCommitMessage.mockResolvedValueOnce({ subject: "Change a", body: "Why." });
    expect((await call("/git/ship/message", { selection: await reviewed() })).json).toEqual({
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

describe("on-demand merge impact", () => {
  async function select(paths: string[]) {
    const result = await call("/git/review", { scope: "staged", paths });
    expect(result.status).toBe(200);
    return (result.json as { selection: { paths: string[]; fingerprint: string } }).selection;
  }

  it("compares the selected index entries only, preserving both checkouts, indexes, objects and refs", async () => {
    const repo = path.join(root, "app");
    const sibling = path.join(root, "sibling");
    const write = (dir: string, file: string, text: string) =>
      fs.writeFileSync(path.join(dir, file), text);
    write(repo, "existing", "base\n");
    write(repo, "overlap", "base\n");
    git(repo, "add", "existing", "overlap");
    git(repo, "commit", "-qm", "base");
    git(repo, "worktree", "add", "-qb", "task", sibling);
    write(repo, "existing", "main\n");
    git(repo, "commit", "-qm", "main", "existing");
    write(sibling, "existing", "task\n");
    git(sibling, "commit", "-qm", "task", "existing");
    write(sibling, "a.txt", "sibling unstaged\n");
    write(sibling, "unrelated", "not selected\n");
    write(sibling, "overlap", "both\n");
    git(sibling, "add", "overlap");
    write(sibling, "new file", "not tracked\n");
    write(repo, "unrelated", "excluded\n");
    write(repo, "overlap", "both\n");
    write(repo, "new file", "tracked\n");
    git(repo, "add", "-A");
    write(repo, "a.txt", "sibling unstaged\n");
    const selection = await select(["a.txt", "overlap", "new file"]);
    const state = () => {
      const output = (dir: string, ...args: string[]) =>
        execFileSync("git", ["--no-optional-locks", ...args], { cwd: dir, encoding: "utf8" });
      return {
        refs: output(repo, "show-ref"),
        objects: output(repo, "count-objects", "-v"),
        checkouts: [repo, sibling].map((dir) => ({
          head: output(dir, "rev-parse", "HEAD"),
          index: fs.readFileSync(
            path.resolve(dir, output(dir, "rev-parse", "--git-path", "index").trim()),
          ),
          files: fs
            .readdirSync(dir)
            .filter((f) => f !== ".git")
            .map((f) => [f, fs.readFileSync(path.join(dir, f))]),
        })),
      };
    };
    const before = state();
    const result = await call("/git/merge-impact", { selection });
    expect(state()).toEqual(before);
    expect(result).toEqual({
      status: 200,
      json: {
        fingerprint: selection.fingerprint,
        tasks: [
          {
            task: "task",
            status: "checked",
            uncommitted: true,
            newConflicts: ["a.txt", "new file"],
            existingConflicts: ["existing"],
            overlapOnly: ["overlap"],
            resolvedConflicts: [],
          },
        ],
      },
    });
  });

  it("checks the main checkout from a linked worktree, refusing an incomplete sibling snapshot", async () => {
    const { gitReview } = await import("./review-routes.js");
    const { mergeImpact } = await import("./merge-impact.js");
    const repo = path.join(root, "app");
    const linked = path.join(root, "linked");
    git(repo, "worktree", "add", "-qb", "task", linked);
    git(linked, "rm", "a.txt");
    const { selection } = await gitReview(linked, "staged", ["a.txt"], "owner");
    await expect(mergeImpact(linked, "another", selection)).rejects.toThrow(/selection changed/);
    const branches = await import("./git-branches.js");
    const commands = vi.spyOn(branches, "runUserGit");
    try {
      const impact = await mergeImpact(linked, "owner", selection);
      expect(impact.tasks).toMatchObject([{ task: "main", newConflicts: ["a.txt"] }]);
      const init = commands.mock.calls.find(([args]) => args[0] === "init");
      expect(init?.[2]?.env?.GIT_CONFIG_GLOBAL).toBe(path.join(init![1], "empty.gitconfig"));
    } finally {
      commands.mockRestore();
    }
    git(repo, "add", "a.txt");
    fs.writeFileSync(path.join(repo, "a.txt"), "a\n");
    expect((await mergeImpact(linked, "owner", selection)).tasks).toMatchObject([
      { task: "main", status: "not-checked" },
    ]);
  });

  it("distinguishes clear and unavailable siblings and refuses stale selections", async () => {
    const repo = path.join(root, "app");
    git(repo, "add", "a.txt");
    const selection = await select(["a.txt"]);
    git(repo, "worktree", "add", "-qb", "clean", path.join(root, "clean"));
    git(repo, "worktree", "add", "-qb", "missing", path.join(root, "missing"));
    fs.renameSync(path.join(root, "missing"), path.join(root, "moved"));
    const result = await call("/git/merge-impact", { selection });
    expect(result.json).toMatchObject({
      tasks: [
        {
          task: "clean",
          status: "checked",
          uncommitted: false,
          newConflicts: [],
          existingConflicts: [],
          overlapOnly: [],
        },
        { task: "missing", status: "not-checked" },
      ],
    });
    expect(
      (await call("/git/merge-impact", { selection: { ...selection, paths: ["../a.txt"] } }))
        .status,
    ).toBe(409);
    fs.writeFileSync(path.join(repo, "a.txt"), "changed");
    git(repo, "add", "a.txt");
    expect((await call("/git/merge-impact", { selection })).status).toBe(409);
  });
});
