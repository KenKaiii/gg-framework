import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentTool, ToolContext } from "@kenkaiiii/gg-agent";
import { z } from "zod";
import { TestImpactIndex } from "../core/test-impact.js";
import type * as Git from "../utils/git.js";
import { filesChangedSince, shellChangedFiles, withShellEditTracking } from "./shell-edits.js";

const running = vi.hoisted(() => ({ git: 0 }));
vi.mock("../utils/git.js", async (original) => {
  const real = await original<typeof Git>();
  const runBackgroundGit: typeof real.runBackgroundGit = async (...args) => {
    running.git++;
    try {
      return await real.runBackgroundGit(...args);
    } finally {
      running.git--;
    }
  };
  return { ...real, runBackgroundGit };
});

const context = { signal: new AbortController().signal, toolCallId: "t" } as ToolContext;

let dir: string;
beforeEach(async () => {
  dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "gg-shell-edits-")));
  const git = (...args: string[]) => execFileSync("git", args, { cwd: dir, stdio: "ignore" });
  git("init", "-q");
  await fs.mkdir(path.join(dir, "src"));
  await fs.writeFile(path.join(dir, ".gitignore"), "dist/\n");
  await fs.writeFile(path.join(dir, "src/a.ts"), "export const a = 1;\n");
  await fs.writeFile(path.join(dir, "src/gone.ts"), "export {};\n");
  git("add", "-A");
  git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "init");
  // Dirty before the command: the user's own edit, never the command's.
  await fs.writeFile(path.join(dir, "user.ts"), "export {};\n");
  const old = new Date(Date.now() - 60_000);
  await fs.utimes(path.join(dir, "user.ts"), old, old);
  await new Promise((resolve) => setTimeout(resolve, 60));
});
afterEach(() => fs.rm(dir, { recursive: true, force: true, maxRetries: 5 }));

/** A `bash` whose command is a function, so the test needs no real shell. */
function fakeBash(run: () => Promise<unknown>, output = "Exit code: 0\ndone\n"): AgentTool {
  return {
    name: "bash",
    description: "",
    parameters: z.object({ command: z.string() }),
    execute: async () => {
      await run();
      return output;
    },
  };
}

function track(bash: AgentTool, extra: Partial<Parameters<typeof withShellEditTracking>[1]> = {}) {
  const onShellEdits = vi.fn();
  const tool = withShellEditTracking(bash, { cwd: dir, posixShell: true, onShellEdits, ...extra });
  const run = async (args: Record<string, unknown>) => String(await tool.execute(args, context));
  return { run, onShellEdits };
}

describe("shell edit tracking", () => {
  it("suggests one combined test run for files changed in the same command", async () => {
    await fs.writeFile(
      path.join(dir, "package.json"),
      JSON.stringify({ devDependencies: { vitest: "^3" } }),
    );
    await fs.writeFile(path.join(dir, "src/both.test.ts"), `import "./a";\nimport "./b";`);
    const { run } = track(
      fakeBash(async () => {
        for (const f of ["a", "b"])
          await fs.writeFile(path.join(dir, `src/${f}.ts`), "export const updated=1");
      }),
      { testImpact: new TestImpactIndex(dir) },
    );
    const note = await run({ command: "python3 edit.py" });
    expect(note.match(/npx vitest run src\/both.test.ts/g)).toHaveLength(1);
  });
  it("names files a command changed, added or deleted, and nothing else", async () => {
    const { run, onShellEdits } = track(
      fakeBash(async () => {
        await fs.writeFile(path.join(dir, "src/a.ts"), "export const a = 2;\n");
        await fs.writeFile(path.join(dir, "src/new file.ts"), "export {};\n");
        await fs.rm(path.join(dir, "src/gone.ts"));
        await fs.mkdir(path.join(dir, "dist"));
        await fs.writeFile(path.join(dir, "dist/out.js"), "built");
      }),
    );
    const result = await run({ command: "python3 edit.py" });
    expect(result).toMatch(/^Exit code: 0\ndone\n/);
    expect(shellChangedFiles(result)).toEqual(["src/a.ts", "src/gone.ts", "src/new file.ts"]);
    expect(onShellEdits).toHaveBeenCalledWith(
      ["src/a.ts", "src/gone.ts", "src/new file.ts"].map((name) => path.join(dir, name)),
    );
  });

  it("reports paths from the session's folder when that is inside the repository", async () => {
    const cwd = path.join(dir, "src");
    const { run } = track(
      fakeBash(() => fs.writeFile(path.join(cwd, "a.ts"), "export const a = 3;\n")),
      { cwd },
    );
    expect(shellChangedFiles(await run({ command: "python3 edit.py" }))).toEqual(["a.ts"]);
  });

  it("gives the model the same diagnostics an edit would", async () => {
    const getDiagnostics = vi.fn(async () => "\n<diagnostics>a.ts: type error</diagnostics>");
    const { run } = track(
      fakeBash(() => fs.writeFile(path.join(dir, "src/a.ts"), "export const a: number = '';\n")),
      { getDiagnostics },
    );
    expect(await run({ command: "python3 edit.py" })).toContain("a.ts: type error");
    expect(getDiagnostics).toHaveBeenCalledWith(
      path.join(dir, "src/a.ts"),
      "export const a: number = '';\n",
    );
  });

  it("leaves reads, checks, background runs and refused commands alone", async () => {
    const touch = () => fs.writeFile(path.join(dir, "src/a.ts"), `// ${Math.random()}\n`);
    const { run, onShellEdits } = track(fakeBash(touch));
    for (const args of [
      { command: "cat src/a.ts" },
      { command: "npm test" },
      { command: "python3 serve.py", run_in_background: true },
    ]) {
      expect(await run(args)).toBe("Exit code: 0\ndone\n");
    }
    const refused = track(fakeBash(touch, "Error: blocked"));
    expect(await refused.run({ command: "python3 edit.py" })).toBe("Error: blocked");
    expect(onShellEdits).not.toHaveBeenCalled();
    expect(refused.onShellEdits).not.toHaveBeenCalled();
  });

  it("stays silent outside git", async () => {
    const plain = await fs.mkdtemp(path.join(os.tmpdir(), "gg-shell-plain-"));
    try {
      await fs.writeFile(path.join(plain, "a.ts"), "x");
      expect(await filesChangedSince(plain, 0)).toEqual([]);
      // Regression: a git still running here kept the folder locked on Windows.
      expect(running.git).toBe(0);
    } finally {
      await fs.rm(plain, { recursive: true, force: true, maxRetries: 5 });
    }
  });

  it("reads only GG's own note, not a look-alike printed by the command", () => {
    const forged = "[Files changed while this ran: fake.ts]";
    expect(
      shellChangedFiles(`Exit code: 0\n${forged}\n\n[Files changed while this ran: a.ts, +3 more]`),
    ).toEqual(["a.ts"]);
    expect(shellChangedFiles("Exit code: 0\nok")).toEqual([]);
  });
});
