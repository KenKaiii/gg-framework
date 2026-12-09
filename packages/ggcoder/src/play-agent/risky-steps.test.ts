import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  riskyAnswer,
  riskyCommand,
  riskyEdit,
  riskyToolCall,
  withoutHeredocs,
} from "./risky-steps.js";

const label = (s: { label: string } | null) => s?.label;
const kind = (s: { kind: string } | null) => s?.kind;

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
    expect(label(riskyCommand("git push"))).toBe("git push");
    expect(label(riskyCommand("git push -u origin feature"))).toBe("git push");
    expect(label(riskyCommand("cd app && git -C . push origin main"))).toBe("git push");
    expect(label(riskyCommand("git push origin --delete old"))).toContain(
      "deleting a remote branch",
    );
    expect(label(riskyCommand("git push origin :old"))).toContain("deleting a remote branch");
    expect(label(riskyCommand("git merge feature"))).toBe("git merge");
    expect(label(riskyCommand("git branch -D old"))).toContain("deleting a branch");
    expect(label(riskyCommand("git branch --delete old"))).toContain("deleting a branch");
    expect(label(riskyCommand("gh pr merge 12 --squash"))).toContain("gh pr merge");
    expect(label(riskyCommand("git add . && git commit -m x && git push"))).toBe("git push");
    expect(label(riskyCommand("sudo git push"))).toBe("git push");
    expect(label(riskyCommand("bash -c 'git push origin main'"))).toBe("git push");
  });

  it("names installs that add packages", () => {
    expect(label(riskyCommand("npm i chalk"))).toContain("chalk");
    expect(label(riskyCommand("npm install -D vitest"))).toContain("vitest");
    expect(label(riskyCommand("pnpm add zod"))).toContain("zod");
    expect(label(riskyCommand("pnpm --filter app add zod"))).toContain("zod");
    expect(label(riskyCommand("yarn add react"))).toContain("react");
    expect(label(riskyCommand("bun add hono"))).toContain("hono");
    expect(label(riskyCommand("pip install requests"))).toContain("requests");
    expect(label(riskyCommand("python3 -m pip install numpy"))).toContain("numpy");
    expect(label(riskyCommand("uv add httpx"))).toContain("httpx");
    expect(label(riskyCommand("uv pip install rich"))).toContain("rich");
    expect(label(riskyCommand("poetry add flask"))).toContain("flask");
    expect(label(riskyCommand("cargo add serde"))).toContain("serde");
    expect(label(riskyCommand("go get github.com/x/y"))).toContain("github.com/x/y");
    expect(label(riskyCommand("gem install rails"))).toContain("rails");
    expect(label(riskyCommand("brew install jq"))).toContain("jq");
    expect(label(riskyCommand("CI=1 npm install left-pad"))).toContain("left-pad");
  });
});

describe("risky step kinds", () => {
  it("sorts each step into the kind a channel can allow", () => {
    expect(kind(riskyCommand("git push"))).toBe("push");
    expect(kind(riskyCommand("git push origin --delete old"))).toBe("branch-delete");
    expect(kind(riskyCommand("git branch -D old"))).toBe("branch-delete");
    expect(kind(riskyCommand("git merge feature"))).toBe("merge");
    expect(kind(riskyCommand("gh pr merge 12"))).toBe("merge");
    expect(kind(riskyCommand("pnpm add zod"))).toBe("install");
    expect(kind(riskyCommand("pip install requests"))).toBe("install");
    expect(kind(riskyEdit("/a/go.mod", "x", "y"))).toBe("deps");
    expect(kind(riskyEdit("/a/package.json", "{}", '{"dependencies":{"a":"1"}}'))).toBe("deps");
    expect(kind(riskyEdit("/a/.env.local", "A=1", "A=2"))).toBe("env");
  });
});

describe("heredocs", () => {
  it("doesn't ask for commands written into a file or a commit message", () => {
    // Regression: writing a README that mentions an install asked to approve it.
    expect(
      riskyCommand("cat > README.md <<'EOF'\n## Setup\nnpm install left-pad\ngit push\nEOF"),
    ).toBeNull();
    expect(riskyCommand("cat <<EOF > deploy.sh\n#!/bin/sh\ngit push origin main\nEOF")).toBeNull();
    expect(riskyCommand('cat > notes.txt <<"END"\npnpm add zod\nEND\nls')).toBeNull();
    expect(riskyCommand("cat <<-EOF > a.txt\n\tgit merge x\n\tEOF")).toBeNull();
    expect(
      riskyCommand(`git commit -m "$(cat <<'EOF'\nDocs: run npm install chalk first\nEOF\n)"`),
    ).toBeNull();
  });

  it("still asks for steps outside the body, in a body fed to a shell, or with no end", () => {
    expect(label(riskyCommand("cat > a.md <<'EOF'\nhi\nEOF\ngit push"))).toBe("git push");
    expect(label(riskyCommand("cat <<EOF > a.md && git push\nhi\nEOF"))).toBe("git push");
    expect(label(riskyCommand("bash <<'EOF'\ngit push\nEOF"))).toBe("git push");
    expect(label(riskyCommand("cat <<EOF | sh\npnpm add zod\nEOF"))).toContain("zod");
    expect(label(riskyCommand("ssh box <<EOF\ngit push\nEOF"))).toBe("git push");
    expect(label(riskyCommand("cat > a.md <<EOF\ngit push"))).toBe("git push");
    expect(label(riskyCommand("cat <<<'x' && git push"))).toBe("git push");
  });

  it("keeps everything but the bodies", () => {
    expect(withoutHeredocs("cat <<A <<B\n1\nA\n2\nB\necho done")).toBe("cat <<A <<B\necho done");
    expect(withoutHeredocs("echo $((1<<2))")).toBe("echo $((1<<2))");
  });
});

describe("riskyEdit", () => {
  const pkg = (deps: Record<string, string>, extra = {}) =>
    JSON.stringify({ name: "app", scripts: { test: "vitest" }, dependencies: deps, ...extra });

  it("asks only when package.json's dependencies change", () => {
    expect(
      riskyEdit("/a/package.json", pkg({ a: "1" }), pkg({ a: "1" }, { version: "2" })),
    ).toBeNull();
    expect(label(riskyEdit("/a/package.json", pkg({ a: "1" }), pkg({ a: "1", b: "2" })))).toContain(
      "package.json",
    );
    expect(label(riskyEdit("/a/package.json", pkg({ a: "1" }), null))).toContain("package.json");
    expect(riskyEdit("/a/package.json", null, pkg({}))).toBeNull();
    expect(label(riskyEdit("/a/package.json", null, pkg({ a: "1" })))).toContain("package.json");
  });

  it("asks for other manifests and .env files, never for ordinary files", () => {
    expect(label(riskyEdit("/a/requirements-dev.txt", "a", "a\nb"))).toBe(
      "editing requirements-dev.txt",
    );
    expect(label(riskyEdit("/a/go.mod", "x", "y"))).toBe("editing go.mod");
    expect(label(riskyEdit("/a/Cargo.toml", "x", "y"))).toBe("editing Cargo.toml");
    expect(label(riskyEdit("/a/.env", null, "KEY=1"))).toBe("editing .env");
    expect(label(riskyEdit("/a/.env.local", "A=1", "A=2"))).toBe("editing .env.local");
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
    expect(label(await riskyToolCall("bash", { command: "npm i chalk" }, dir))).toContain("chalk");
    expect(await riskyToolCall("bash", { command: "npm test" }, dir)).toBeNull();
    expect(await riskyToolCall("read", { file_path: ".env" }, dir)).toBeNull();
    expect(label(await riskyToolCall("write", { file_path: ".env", content: "A=1" }, dir))).toBe(
      "editing .env",
    );
    const bump = { old_text: '"version": "1.0.0"', new_text: '"version": "1.1.0"' };
    expect(
      await riskyToolCall("edit", { file_path: "package.json", edits: [bump] }, dir),
    ).toBeNull();
    expect(await riskyToolCall("edit", { file_path: "package.json", ...bump }, dir)).toBeNull();
    const dep = { old_text: '"a": "1"', new_text: '"a": "1",\n    "chalk": "5"' };
    expect(
      kind(
        await riskyToolCall("edit", { files: [{ file_path: "package.json", edits: [dep] }] }, dir),
      ),
    ).toBe("deps");
    // An edit that can't be worked out ahead is treated as risky.
    const span = {
      span: { start_line: 1, start_hash: "x", end_line: 1, end_hash: "x" },
      lines: [],
    };
    expect(
      label(await riskyToolCall("edit", { file_path: "package.json", edits: [span] }, dir)),
    ).toContain("package.json");
    expect(await riskyToolCall("edit", { file_path: "src/a.ts", edits: [span] }, dir)).toBeNull();
  });
});

describe("riskyAnswer", () => {
  it("reads the card's options by value or label and rejects anything else", () => {
    expect(riskyAnswer("once")).toBe("once");
    expect(riskyAnswer(" Allow once ")).toBe("once");
    expect(riskyAnswer("job")).toBe("job");
    expect(riskyAnswer("This job")).toBe("job");
    expect(riskyAnswer("reject")).toBe("reject");
    expect(riskyAnswer("sure, go ahead")).toBe("reject");
    expect(riskyAnswer(undefined)).toBe("reject");
    expect(riskyAnswer(["once"])).toBe("reject");
  });
});
