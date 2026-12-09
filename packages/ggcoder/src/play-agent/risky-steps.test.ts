import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { riskyCommand, riskyEdit, riskyToolCall } from "./risky-steps.js";

describe("riskyCommand", () => {
  it("lets everyday commands through", () => {
    for (const c of [
      "ls -la",
      "git status",
      "git log --oneline",
      "git branch",
      "git branch -a",
      "git merge --abort",
      "git merge-base main HEAD",
      "pnpm test",
      "npm run build",
      "npm install",
      "npm i",
      "npm ci",
      "pnpm install --frozen-lockfile",
      "yarn",
      "bun install",
      "pip install -r requirements.txt",
      "pip install -e .",
      "uv sync",
      "pip list",
      "go build ./...",
      "go install ./...",
      "cargo build",
      "gh pr view 12",
      "gh pr create --fill",
      'echo "git push is risky"',
      "pnpm --filter app test",
    ]) {
      expect(riskyCommand(c), c).toBeNull();
    }
  });

  it("names pushes, merges, branch deletes and pull request merges", () => {
    expect(riskyCommand("git push")).toBe("git push");
    expect(riskyCommand("git push -u origin feature")).toBe("git push");
    expect(riskyCommand("cd app && git -C . push origin main")).toBe("git push");
    expect(riskyCommand("git push origin --delete old")).toContain("deleting a remote branch");
    expect(riskyCommand("git push origin :old")).toContain("deleting a remote branch");
    expect(riskyCommand("git merge feature")).toBe("git merge");
    expect(riskyCommand("git branch -D old")).toContain("deleting a branch");
    expect(riskyCommand("git branch --delete old")).toContain("deleting a branch");
    expect(riskyCommand("gh pr merge 12 --squash")).toContain("gh pr merge");
    expect(riskyCommand("git add . && git commit -m x && git push")).toBe("git push");
    expect(riskyCommand("sudo git push")).toBe("git push");
    expect(riskyCommand("bash -c 'git push origin main'")).toBe("git push");
  });

  it("names installs that add packages", () => {
    expect(riskyCommand("npm i chalk")).toContain("chalk");
    expect(riskyCommand("npm install -D vitest")).toContain("vitest");
    expect(riskyCommand("pnpm add zod")).toContain("zod");
    expect(riskyCommand("pnpm --filter app add zod")).toContain("zod");
    expect(riskyCommand("yarn add react")).toContain("react");
    expect(riskyCommand("bun add hono")).toContain("hono");
    expect(riskyCommand("pip install requests")).toContain("requests");
    expect(riskyCommand("python3 -m pip install numpy")).toContain("numpy");
    expect(riskyCommand("uv add httpx")).toContain("httpx");
    expect(riskyCommand("uv pip install rich")).toContain("rich");
    expect(riskyCommand("poetry add flask")).toContain("flask");
    expect(riskyCommand("cargo add serde")).toContain("serde");
    expect(riskyCommand("go get github.com/x/y")).toContain("github.com/x/y");
    expect(riskyCommand("gem install rails")).toContain("rails");
    expect(riskyCommand("brew install jq")).toContain("jq");
    expect(riskyCommand("CI=1 npm install left-pad")).toContain("left-pad");
  });
});

describe("riskyEdit", () => {
  const pkg = (deps: Record<string, string>, extra = {}) =>
    JSON.stringify({ name: "app", scripts: { test: "vitest" }, dependencies: deps, ...extra });

  it("asks only when package.json's dependencies change", () => {
    expect(
      riskyEdit("/a/package.json", pkg({ a: "1" }), pkg({ a: "1" }, { version: "2" })),
    ).toBeNull();
    expect(riskyEdit("/a/package.json", pkg({ a: "1" }), pkg({ a: "1", b: "2" }))).toContain(
      "package.json",
    );
    expect(riskyEdit("/a/package.json", pkg({ a: "1" }), null)).toContain("package.json");
    expect(riskyEdit("/a/package.json", null, pkg({}))).toBeNull();
    expect(riskyEdit("/a/package.json", null, pkg({ a: "1" }))).toContain("package.json");
  });

  it("asks for other manifests and .env files, never for ordinary files", () => {
    expect(riskyEdit("/a/requirements-dev.txt", "a", "a\nb")).toBe("editing requirements-dev.txt");
    expect(riskyEdit("/a/go.mod", "x", "y")).toBe("editing go.mod");
    expect(riskyEdit("/a/Cargo.toml", "x", "y")).toBe("editing Cargo.toml");
    expect(riskyEdit("/a/.env", null, "KEY=1")).toBe("editing .env");
    expect(riskyEdit("/a/.env.local", "A=1", "A=2")).toBe("editing .env.local");
    expect(riskyEdit("/a/.env.example", "A=", "A=\nB=")).toBeNull();
    expect(riskyEdit("/a/src/index.ts", "x", "y")).toBeNull();
    expect(riskyEdit("/a/go.mod", "x", "x")).toBeNull();
  });
});

describe("riskyToolCall", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), "gg-risky-"));
    await fs.writeFile(
      path.join(dir, "package.json"),
      JSON.stringify({ name: "app", version: "1.0.0", dependencies: { a: "1" } }, null, 2),
    );
  });
  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  it("checks bash, write and edit calls", async () => {
    expect(await riskyToolCall("bash", { command: "npm i chalk" }, dir)).toContain("chalk");
    expect(await riskyToolCall("bash", { command: "npm test" }, dir)).toBeNull();
    expect(await riskyToolCall("read", { file_path: ".env" }, dir)).toBeNull();
    expect(await riskyToolCall("write", { file_path: ".env", content: "A=1" }, dir)).toBe(
      "editing .env",
    );
    const bump = { old_text: '"version": "1.0.0"', new_text: '"version": "1.1.0"' };
    expect(
      await riskyToolCall("edit", { file_path: "package.json", edits: [bump] }, dir),
    ).toBeNull();
    expect(await riskyToolCall("edit", { file_path: "package.json", ...bump }, dir)).toBeNull();
    const dep = { old_text: '"a": "1"', new_text: '"a": "1",\n    "chalk": "5"' };
    expect(
      await riskyToolCall("edit", { files: [{ file_path: "package.json", edits: [dep] }] }, dir),
    ).toContain("package.json");
    // An edit that can't be worked out ahead is treated as risky.
    const span = {
      span: { start_line: 1, start_hash: "x", end_line: 1, end_hash: "x" },
      lines: [],
    };
    expect(
      await riskyToolCall("edit", { file_path: "package.json", edits: [span] }, dir),
    ).toContain("package.json");
    expect(await riskyToolCall("edit", { file_path: "src/a.ts", edits: [span] }, dir)).toBeNull();
  });
});
