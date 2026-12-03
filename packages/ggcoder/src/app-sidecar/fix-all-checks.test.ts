import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { VerifyCommand } from "@kenkaiiii/gg-engine/internal/core/verify-commands.js";
import {
  CHECK_TAIL_BYTES,
  checkSpawn,
  fixChecksCover,
  outputTail,
  uncheckedKinds,
  type FixCheck,
  resolveFixChecks,
  resolveBuildStep,
  resolveSetupSteps,
  runFixChecks,
  scopeFixChecks,
} from "./fix-all-checks.js";
import { FixAllGuardError } from "./fix-all-git.js";

let dir: string;
beforeEach(() => {
  dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "gg-fixall-checks-")));
});
afterEach(() => {
  // runFixChecks resolves only once each child has closed.
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

const cmd = (command: string): VerifyCommand => ({ label: "x", command, language: "javascript" });
const node = (code: string): VerifyCommand => cmd(`node -e ${JSON.stringify(code)}`);
const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe("resolveFixChecks", () => {
  it("uses the project's detected verify commands", async () => {
    fs.writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({ scripts: { lint: "eslint .", test: "vitest run" } }),
    );
    fs.writeFileSync(path.join(dir, "pnpm-lock.yaml"), "");
    fs.writeFileSync(path.join(dir, "index.js"), "1;\n");
    expect((await resolveFixChecks(dir)).map((c) => c.command)).toEqual(["pnpm lint", "pnpm test"]);
  });

  it("refuses a project with no checks", async () => {
    await expect(resolveFixChecks(dir)).rejects.toThrow(FixAllGuardError);
  });

  const put = (rel: string, text = ""): void => {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  };
  const track = (): void => {
    execFileSync("git", ["init", "-q"], { cwd: dir });
    execFileSync("git", ["add", "-A"], { cwd: dir });
  };
  const listed = async (): Promise<string[]> =>
    (await resolveFixChecks(dir)).map((c) => `${c.dir ?? "."}: ${c.command}`);

  it("adds each subproject's own checks, for languages nothing above it checks", async () => {
    put("build.sh", "echo hi\n");
    put("Sources/App.swift", "let a = 1\n");
    put("app/package.json", JSON.stringify({ scripts: { test: "node t.mjs" } }));
    put("app/package-lock.json", "{}");
    put("app/t.mjs", "1;\n");
    put("app/src-tauri/Cargo.toml", "[package]\nname = 'x'\n");
    put("app/src-tauri/inner/Cargo.toml", "[package]\nname = 'y'\n");
    put("fixtures/demo/package.json", JSON.stringify({ scripts: { test: "x" } }));
    put("node_modules/dep/package.json", JSON.stringify({ scripts: { test: "x" } }));
    track();
    expect(await listed()).toEqual([
      ".: git ls-files -z -- '*.sh' '*.bash' | xargs -0 -r shellcheck",
      "app: npm run test",
      "app/src-tauri: cargo clippy --all-targets -- -D warnings",
      "app/src-tauri: cargo fmt --check",
      "app/src-tauri: cargo test",
    ]);
  });

  it("leaves workspace packages to the root's checks", async () => {
    put("package.json", JSON.stringify({ scripts: { test: "pnpm -r test" } }));
    put("pnpm-lock.yaml", "");
    put("pnpm-workspace.yaml", "packages:\n  - packages/*\n");
    put("tsconfig.json", "{}");
    put("packages/a/package.json", JSON.stringify({ scripts: { test: "vitest run" } }));
    put("packages/a/tsconfig.json", "{}");
    track();
    expect(await listed()).toEqual([".: pnpm test"]);
  });

  it("checks a package outside the root's workspace with its own checks", async () => {
    put("package.json", JSON.stringify({ scripts: { typecheck: "tsc", test: "vitest run" } }));
    put("pnpm-lock.yaml", "");
    put("tsconfig.json", "{}");
    put("src/a.ts", "1;\n");
    put("server/package.json", JSON.stringify({ scripts: { test: "vitest run" } }));
    put("server/package-lock.json", "{}");
    put("server/tsconfig.json", "{}");
    put("server/src/b.ts", "1;\n");
    track();
    const all = await listed();
    expect(all.filter((c) => c.startsWith(".:"))).toEqual([".: pnpm typecheck", ".: pnpm test"]);
    expect(all).toContain("server: npm run test");
  });

  it("counts a subproject's checks when the root has none", async () => {
    put("tool/package.json", JSON.stringify({ scripts: { lint: "eslint ." } }));
    put("tool/a.js", "1;\n");
    track();
    expect(await listed()).toEqual(["tool: npm run lint"]);
  });
});

describe("resolveSetupSteps", () => {
  const put = (rel: string, text = ""): void => {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  };
  const check = (command: string, sub?: string): FixCheck => ({
    label: "test",
    command,
    language: "typescript",
    ...(sub ? { dir: sub } : {}),
  });

  it("installs at the root, then in each checked subproject with its own lockfile", async () => {
    put("pnpm-lock.yaml");
    put("app/package-lock.json", "{}");
    put("tool/package.json", "{}");
    put("docs/yarn.lock");
    const steps = await resolveSetupSteps(dir, [
      check("pnpm test"),
      check("npm run test", "app"),
      check("npm run lint", "tool"),
    ]);
    expect(steps.map((s) => `${s.dir ?? "."}: ${s.command}`)).toEqual([
      ".: pnpm install --frozen-lockfile --prefer-offline",
      "app: npm ci --prefer-offline --no-audit --no-fund",
    ]);
    expect(steps.every((s) => s.label === "setup")).toBe(true);
  });

  it("takes the project's own setup command, and nothing when there's none", async () => {
    expect(await resolveSetupSteps(dir, [check("make test")])).toEqual([]);
    put(".gg/worktree.json", JSON.stringify({ setup: "make deps" }));
    expect((await resolveSetupSteps(dir, [check("make test")])).map((s) => s.command)).toEqual([
      "make deps",
    ]);
  });
});

describe("fixChecksCover", () => {
  const checks: FixCheck[] = [
    { label: "lint", command: "shellcheck", language: "bash" },
    { label: "test", command: "npm test", language: "javascript", dir: "app" },
    { label: "test", command: "cargo test", language: "rust", dir: "app/src-tauri" },
  ];
  it("needs a check for a source file's language in its folder or above", () => {
    expect(fixChecksCover(checks, ["build.sh", "app/x.mjs", "app/src-tauri/src/main.rs"])).toBe(
      true,
    );
    // TypeScript and JavaScript count as one.
    expect(fixChecksCover(checks, ["app/types.ts"])).toBe(true);
    expect(fixChecksCover(checks, ["Sources/App.swift"])).toBe(false);
    expect(fixChecksCover(checks, ["src/main.rs"])).toBe(false);
    expect(fixChecksCover(checks, ["app/x.mjs", "Sources/App.swift"])).toBe(false);
    expect(fixChecksCover(checks, ["app\\x.mjs"])).toBe(true);
  });

  it("takes any check in reach for other files", () => {
    expect(fixChecksCover(checks, ["README.md", "app/config.json"])).toBe(true);
    expect(fixChecksCover(checks.slice(1), ["README.md"])).toBe(false);
  });

  it("names what's uncovered", () => {
    expect(uncheckedKinds(checks, ["Sources/A.swift", "app/x.mjs"])).toBe("Swift");
    expect(uncheckedKinds(checks, ["A.swift", "B.kt", "main.go"])).toBe("Go, Kotlin and Swift");
    expect(uncheckedKinds(checks, ["app/x.mjs"])).toBe("");
  });
});

describe("runFixChecks", () => {
  it("runs a subproject's check in its folder and says where when it fails", async () => {
    fs.mkdirSync(path.join(dir, "sub"));
    const where = (code: string): FixCheck => ({ ...node(code), dir: "sub" });
    expect(
      await runFixChecks(dir, [
        where("process.exit(require('path').basename(process.cwd()) === 'sub' ? 0 : 1)"),
      ]),
    ).toEqual({ ok: true });
    const r = await runFixChecks(dir, [where("process.exit(3)")]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.command).toMatch(/\(in sub\)$/);
  });

  it("passes when every command exits 0", async () => {
    expect(await runFixChecks(dir, [node("1"), node("2")])).toEqual({ ok: true });
  });

  it("runs in order and stops at the first failure, with its output tail", async () => {
    const marker = path.join(dir, "third-ran");
    const r = await runFixChecks(dir, [
      node("console.log('first')"),
      node("console.error('\\u001b[31mFAIL\\u001b[0m src/a.test.ts'); process.exit(3)"),
      node(`require('fs').writeFileSync(${JSON.stringify(marker)}, '1')`),
    ]);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.command).toContain("process.exit(3)");
    expect(r.tail).toBe("FAIL src/a.test.ts");
    expect(fs.existsSync(marker)).toBe(false);
  });

  it("says which command starts, in order, so progress can show it", async () => {
    const seen: string[] = [];
    const cmds = [node("1"), node("2")];
    await runFixChecks(dir, cmds, { onCommand: (i, c) => seen.push(`${i}:${c.command}`) });
    expect(seen).toEqual([`0:${cmds[0]!.command}`, `1:${cmds[1]!.command}`]);
  });

  it("caps the tail and starts it on a whole line", () => {
    const long = Array.from({ length: 2000 }, (_, i) => `line ${i}`).join("\n");
    const tail = outputTail(long);
    expect(Buffer.byteLength(tail)).toBeLessThanOrEqual(CHECK_TAIL_BYTES);
    expect(tail.endsWith("line 1999")).toBe(true);
    expect(tail.split("\n")[0]).toMatch(/^line \d+$/);
  });

  it("kills a command and its children on timeout", async () => {
    const pidFile = path.join(dir, "pid");
    // A script file, not `node -e`: Windows runs checks through Git Bash, and inline quoting differs there.
    fs.writeFileSync(
      path.join(dir, "hang.js"),
      "const c = require('child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' });\n" +
        "require('fs').writeFileSync('pid', String(c.pid));\n" +
        "setTimeout(() => {}, 60000);\n",
    );
    const started = Date.now();
    const r = await runFixChecks(dir, [cmd("node hang.js")], { timeoutMs: 3_000 });
    expect(Date.now() - started).toBeLessThan(20_000);
    expect(r, JSON.stringify(r)).toMatchObject({ ok: false, timedOut: true });
    const grandchild = Number(fs.readFileSync(pidFile, "utf8"));
    for (let i = 0; i < 50 && alive(grandchild); i++)
      await new Promise((res) => setTimeout(res, 50));
    expect(alive(grandchild)).toBe(false);
  });

  it("stops at once when aborted", async () => {
    const ac = new AbortController();
    const started = Date.now();
    const running = runFixChecks(dir, [node("setTimeout(()=>{},60000)"), node("1")], {
      signal: ac.signal,
    });
    setTimeout(() => ac.abort(), 300);
    const r = await running;
    expect(r).toMatchObject({ ok: false, aborted: true });
    expect(Date.now() - started).toBeLessThan(10_000);
    expect(await runFixChecks(dir, [node("1")], { signal: ac.signal })).toMatchObject({
      aborted: true,
    });
  });
});

describe("checkSpawn", () => {
  it("falls back to cmd on Windows without Git Bash, passing the command verbatim", () => {
    const r = checkSpawn('pnpm test -- "a b"', {
      platform: "win32",
      env: { ComSpec: "C:\\Windows\\System32\\cmd.exe" },
      exists: () => false,
    });
    expect(r).toEqual({
      file: "C:\\Windows\\System32\\cmd.exe",
      args: ["/d", "/s", "/c", 'pnpm test -- "a b"'],
      isCmdFallback: true,
    });
    expect(checkSpawn("pnpm test", { platform: "darwin", env: {} }).args).toEqual([
      "-o",
      "pipefail",
      "-c",
      "pnpm test",
    ]);
  });
});

describe("scopeFixChecks", () => {
  const write = (rel: string, json: unknown): void => {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), typeof json === "string" ? json : JSON.stringify(json));
  };
  const CHECKS: VerifyCommand[] = [
    { label: "lint", command: "pnpm lint", language: "typescript" },
    { label: "typecheck", command: "pnpm check", language: "typescript" },
    { label: "test", command: "pnpm test", language: "typescript" },
  ];
  const commands = (changed: string[], checks = CHECKS): string[] =>
    scopeFixChecks(dir, checks, changed).map((c) => `${c.label}: ${c.command}`);

  function pnpmWorkspace(rootScripts: Record<string, string>): void {
    write("package.json", { scripts: { lint: "eslint .", ...rootScripts } });
    write("pnpm-workspace.yaml", "packages:\n  - 'packages/*'\n  - app\n  - '!packages/skip'\n");
    write("packages/a/package.json", {
      name: "@x/a",
      scripts: { check: "tsc", test: "vitest run" },
    });
    write("packages/b/package.json", {
      name: "@x/b",
      dependencies: { "@x/a": "workspace:*" },
      scripts: { check: "tsc", test: "vitest run" },
    });
    write("packages/c/package.json", { name: "@x/c", scripts: { test: "vitest run" } });
    write("packages/skip/package.json", { name: "@x/skip", dependencies: { "@x/a": "1" } });
    write("app/package.json", {
      name: "app",
      devDependencies: { "@x/b": "workspace:*" },
      scripts: { check: "tsc" },
    });
  }

  it("narrows typecheck and test to the touched packages and everything that uses them", () => {
    pnpmWorkspace({ check: "pnpm -r check", test: "pnpm -r test" });
    expect(commands(["packages/a/src/x.ts"])).toEqual([
      "lint: pnpm lint",
      "typecheck: pnpm --filter '@x/a' --filter '@x/b' --filter 'app' run check",
      "test: pnpm --filter '@x/a' --filter '@x/b' run test",
    ]);
  });

  it("drops a check none of the touched packages has", () => {
    pnpmWorkspace({ check: "pnpm -r check", test: "pnpm -r test" });
    expect(commands(["packages/c/index.ts"])).toEqual([
      "lint: pnpm lint",
      "test: pnpm --filter '@x/c' run test",
    ]);
  });

  it("keeps the full checks for a change outside every package, or none at all", () => {
    pnpmWorkspace({ check: "pnpm -r check", test: "pnpm -r test" });
    const full = CHECKS.map((c) => `${c.label}: ${c.command}`);
    expect(commands(["package.json"])).toEqual(full);
    expect(commands(["packages/a/x.ts", "tsconfig.base.json"])).toEqual(full);
    expect(commands([])).toEqual(full);
  });

  it("leaves a root script alone when it does more than run each package's own", () => {
    pnpmWorkspace({ check: "tsc -b", test: "vitest run --project all" });
    expect(commands(["packages/a/src/x.ts"])).toEqual(
      CHECKS.map((c) => `${c.label}: ${c.command}`),
    );
  });

  it("leaves a project without workspaces alone", () => {
    write("package.json", { scripts: { check: "pnpm -r check", test: "pnpm -r test" } });
    expect(commands(["src/x.ts"])).toEqual(CHECKS.map((c) => `${c.label}: ${c.command}`));
  });

  it("narrows npm workspaces by folder", () => {
    write("package.json", {
      workspaces: ["packages/*"],
      scripts: { test: "npm test --workspaces --if-present" },
    });
    write("packages/a/package.json", { name: "a", scripts: { test: "node t.js" } });
    write("packages/b/package.json", { name: "b", scripts: { test: "node t.js" } });
    const npm: VerifyCommand[] = [{ label: "test", command: "npm test", language: "javascript" }];
    expect(commands(["packages/b/t.js"], npm)).toEqual([
      "test: npm run test --workspace='packages/b'",
    ]);
  });
});

describe("resolveBuildStep", () => {
  const pkg = (rel: string, scripts: Record<string, string>): void => {
    fs.mkdirSync(path.join(dir, rel), { recursive: true });
    fs.writeFileSync(path.join(dir, rel, "package.json"), JSON.stringify({ scripts }));
  };

  it("is the folder's build script, with its own runner", () => {
    pkg(".", { build: "tsc", test: "vitest run" });
    fs.writeFileSync(path.join(dir, "package-lock.json"), "{}");
    expect(resolveBuildStep(dir)?.command).toBe("npm run build");
    pkg("app", { build: "vite build" });
    fs.writeFileSync(path.join(dir, "app", "bun.lockb"), "");
    expect(resolveBuildStep(dir, "app")).toMatchObject({ command: "bun run build", dir: "app" });
  });

  it("is nothing without a build script", () => {
    pkg(".", { test: "vitest run" });
    expect(resolveBuildStep(dir)).toBeNull();
    expect(resolveBuildStep(dir, "missing")).toBeNull();
  });
});
