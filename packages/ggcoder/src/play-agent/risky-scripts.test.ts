import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentTool, ToolContext } from "@kenkaiiii/gg-agent";
import { launchedCommands, writtenFiles } from "./risky-code.js";
import { createRiskyGate } from "./risky-gate.js";
import { savedSteps } from "./risky-scripts.js";
import { riskyCalls, riskyToolCall } from "./risky-tool-call.js";

let root = "";

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "gg-risky-scripts-"));
});
afterEach(() => fs.rm(root, { recursive: true, force: true }));

async function project(files: Record<string, string | object>): Promise<void> {
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(root, name);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, typeof text === "string" ? text : JSON.stringify(text));
  }
}

const labels = async (command: string, dir = root): Promise<string[]> =>
  (await savedSteps(command, dir, root)).map((s) => s.label);

describe("shell scripts", () => {
  it("names what a saved script does, however it is run", async () => {
    // Regression: only the command line was read, so `bash release.sh` pushed unasked.
    await project({
      "scripts/release.sh": "#!/bin/bash\nset -e\ngit add .\ngit push origin main\n",
    });
    for (const command of [
      "bash scripts/release.sh",
      "./scripts/release.sh patch",
      "bash -eo pipefail scripts/release.sh",
      "source scripts/release.sh",
      "cd scripts && ./release.sh",
      "bash -c 'sh scripts/release.sh'",
      "pnpm test && timeout 60 bash scripts/release.sh",
    ]) {
      expect(await labels(command), command).toEqual([
        `git push, in ${path.join("scripts", "release.sh")}`,
      ]);
    }
  });

  it("follows scripts that run each other, and ends when they loop", async () => {
    await project({
      "ship.sh": 'DIR="$(cd "$(dirname "$0")" && pwd)"\nbash "$DIR/ci/steps.sh"\n',
      "ci/steps.sh": '. "$(dirname "$0")/lib.sh"\nbash ship.sh\n',
      "ci/lib.sh": "npm install left-pad\ngh pr merge 4\n",
    });
    const lib = path.join("ci", "lib.sh");
    expect(await labels("./ship.sh")).toEqual([
      `installing left-pad (npm install), in ${lib}`,
      `merging a pull request (gh pr merge), in ${lib}`,
    ]);
  });

  it("follows helper functions and sums up a long list", async () => {
    await project({
      "setup.sh":
        'step() { echo "$1"; shift; "$@"; }\nstep "Git" brew install git\nstep "FFmpeg" brew install ffmpeg\n',
    });
    expect(await labels("bash setup.sh")).toEqual([
      "installing git (brew install) and 1 more, in setup.sh",
    ]);
  });

  it("lets scripts that only talk about risky steps through", async () => {
    await project({
      "check.sh": '# then git push\necho "Now run: git push origin main"\npnpm test\ngit status\n',
      "build.sh": 'echo \'{"type":"module"}\' > dist/package.json\nnpm ci\n',
    });
    expect(await labels("bash check.sh && bash build.sh && bash missing.sh")).toEqual([]);
  });

  it("lets a dry run through only when the script knows about dry runs", async () => {
    await project({
      "a.sh": '[ "$1" = --dry-run ] && exit 0\ngit push\n',
      "b.sh": "git push\n",
    });
    expect(await labels("bash a.sh --dry-run")).toEqual([]);
    expect(await labels("bash b.sh --dry-run")).toHaveLength(1);
  });
});

describe("package scripts, make and just", () => {
  it("reads the script named, with its pre and post scripts", async () => {
    await project({
      "package.json": {
        scripts: {
          test: "vitest run",
          prebuild: "npm update @acme/core",
          build: "tsc",
          release: "pnpm build && node scripts/tag.mjs",
          postversion: "git push --follow-tags",
          ship: "np",
        },
      },
      "scripts/tag.mjs":
        'import { execSync } from "node:child_process";\nexecSync("git push --tags");\n',
      "src/a.ts": "",
    });
    const tag = `git push, in ${path.join("scripts", "tag.mjs")}`;
    const build = 'upgrading @acme/core (npm update), in the "prebuild" script';
    expect(await labels("pnpm test")).toEqual([]);
    expect(await labels("npm run build")).toEqual([build]);
    expect((await labels("yarn release")).sort()).toEqual([tag, build].sort());
    expect(await labels("npm version patch")).toEqual(['git push, in the "postversion" script']);
    expect(await labels("bun run ship", path.join(root, "src"))).toEqual([
      'git push (by np), in the "ship" script',
    ]);
  });

  it("reads the right package in a workspace", async () => {
    await project({
      "package.json": { name: "root", scripts: { deploy: "echo hi" } },
      "apps/web/package.json": { name: "@acme/web", scripts: { deploy: "git push heroku" } },
      "apps/api/package.json": { name: "@acme/api", scripts: { deploy: "echo hi" } },
    });
    expect(await labels("pnpm deploy")).toEqual([]);
    expect(await labels("pnpm --filter @acme/api deploy")).toEqual([]);
    for (const command of [
      "pnpm --filter @acme/web deploy",
      "pnpm --filter=./apps/web run deploy",
      "npm run deploy -w @acme/web",
      "npm --prefix apps/web run deploy",
      "yarn workspace @acme/web deploy",
      "pnpm -r run deploy",
      "npx turbo run deploy",
    ]) {
      expect(await labels(command), command).toEqual(['git push, in the "deploy" script']);
    }
  });

  it("reads make and just targets and what they need", async () => {
    await project({
      Makefile:
        "REMOTE := origin\n.PHONY: all release\nall:\n\techo hi\n\npush:\n\t@git push $(REMOTE)\n\nrelease: all push\n\techo done\n",
      justfile: "default:\n  echo hi\n\npublish version: default\n  git push origin {{version}}\n",
    });
    expect(await labels("make")).toEqual([]);
    expect(await labels("make -j 4 release V=1")).toEqual(['git push, in the "push" target']);
    expect(await labels("just")).toEqual([]);
    expect(await labels("just publish 1.2")).toEqual(['git push, in the "publish" recipe']);
    expect(await labels("make -d release")).toEqual(['git push, in the "push" target']);
  });

  it("reads on when a make or just flag has no value it can see", async () => {
    // Regression: `$(` ends the words, so the missing folder threw and the command failed.
    await project({
      Makefile: "all:\n\t$(MAKE) -C $(SUBDIR) all\n\tgit push\n",
      justfile: "default:\n  git push\n",
    });
    const target = ['git push, in the "all" target'];
    expect(await labels("make -C $(git rev-parse --show-toplevel) build")).toEqual(target);
    expect(await labels("make -f $(ls Makefile)")).toEqual(target);
    expect(await labels("just -d $(pwd) x")).toEqual(['git push, in the "default" recipe']);
  });
});

describe("node and python scripts", () => {
  it("names the commands they start and the files they change", async () => {
    await project({
      "push.py":
        'import subprocess\nsubprocess.run(["git", "push", "origin", branch], check=True)\n',
      "tool/__main__.py": 'import os\nos.system("pip install requests")\n',
      "run.ts": 'import { spawn } from "child_process";\nspawn("pnpm", ["add", "zod"], { cwd });\n',
      "env.mjs": 'const file = join(root, ".env");\nwriteFileSync(file, "A=1");\n',
      "go.rb": "#!/usr/bin/env ruby\nsystem('git push')\n",
    });
    expect(await labels("python3 push.py main")).toEqual(["git push, in push.py"]);
    expect(await labels("python -m tool")).toEqual([
      `installing requests (pip install), in ${path.join("tool", "__main__.py")}`,
    ]);
    const added = ["installing zod (pnpm add), in run.ts"];
    expect(await labels("npx -y tsx run.ts")).toEqual(added);
    expect(await labels("node --import tsx run.ts")).toEqual(added);
    expect(await labels("node env.mjs")).toEqual(["editing .env, in env.mjs"]);
    expect(await labels("./go.rb")).toEqual(["git push, in go.rb"]);
  });

  it("follows helpers beside a script, but not an app's own code", async () => {
    const pushes =
      'import { execSync } from "child_process";\nexport const go = () => execSync("git push");\n';
    await project({
      "scripts/release.mjs": 'import { go } from "./lib/git.mjs";\ngo();\n',
      "scripts/lib/git.mjs": pushes,
      "src/main.ts": 'import { go } from "./git.js";\n',
      "src/git.ts": pushes,
      "dist/cli.js": pushes,
      "src/git.test.ts": pushes,
    });
    expect(await labels("node scripts/release.mjs")).toEqual([
      `git push, in ${path.join("scripts", "lib", "git.mjs")}`,
    ]);
    expect(await labels("tsx src/main.ts; node dist/cli.js; tsx src/git.test.ts")).toEqual([]);
  });

  it("doesn't take a version bump for a dependency change", async () => {
    const write = 'writeFileSync("package.json", JSON.stringify(pkg));';
    await project({
      "bump.mjs": `pkg.version = v;\n${write}`,
      "dep.mjs": `pkg.dependencies.a = v;\n${write}`,
    });
    expect(await labels("node bump.mjs")).toEqual([]);
    expect(await labels("node dep.mjs")).toEqual([
      "changing dependencies in package.json, in dep.mjs",
    ]);
  });
});

describe("launchedCommands", () => {
  const js = (code: string) => launchedCommands(`import "child_process";\n${code}`);

  it("reads commands in any of their usual spellings", () => {
    expect(js("await $`git push`")).toEqual(["git push"]);
    expect(js('git("push", "origin")')).toEqual(["'git' 'push' 'origin'"]);
    expect(js("run('git', ['push', ...rest])")).toEqual(["'git' 'push'"]);
    expect(launchedCommands('execSync("git push")')).toEqual([]);
  });

  it("skips comments, messages and help, even around odd quotes", () => {
    expect(
      js(`// git push\nconsole.log("git push " + x);\nthrow new Error("npm install failed");
const page = \`<p>\${a ? \`git push\` : "don't"}</p>\`;
const usage = \`\n  npm install acme\n\`;\nconst q = /["']/g; exec("git status");`),
    ).toEqual(["git status"]);
  });
});

describe("writtenFiles", () => {
  it("finds what is written, not what is read or built", () => {
    expect(writtenFiles('fs.writeFileSync(path.join(root, ".env"), text)')).toEqual([".env"]);
    expect(writtenFiles('open(".env", "a").write("A=1")')).toEqual([".env"]);
    expect(writtenFiles('Path("app/.env").write_text(t)')).toEqual([".env"]);
    expect(writtenFiles('open(".env").read(); writeFileSync(out, readFileSync(".env"))')).toEqual(
      [],
    );
    expect(writtenFiles('writeFileSync(join(distDir, "package.json"), "{}")')).toEqual([]);
  });
});

describe("tool calls", () => {
  it("checks saved scripts for bash and the live preview", async () => {
    await project({ "ship.sh": "git push\n" });
    const found = [{ kind: "push", label: "git push, in ship.sh" }];
    expect(await riskyToolCall("bash", { command: "bash ship.sh" }, root)).toEqual(found);
    expect(await riskyToolCall("live_preview", { rebuild: "./ship.sh" }, root)).toEqual(found);
  });

  it("follows a kept shell into the folder it moved to", async () => {
    await project({ "deep/er/ship.sh": "git push\n" });
    const calls = riskyCalls(root);
    const ship = { command: "./ship.sh", persist: true };
    const move = { command: "cd deep/er", persist: true };
    await calls.run("bash", move, () => "Error: refused");
    await calls.run("bash", { ...move, run_in_background: true }, () => "started");
    expect(await calls.check("bash", ship)).toEqual([]);
    await calls.run("bash", move, () => "Exit code: 0");
    expect(await calls.check("bash", ship)).toHaveLength(1);
    expect(await calls.check("bash", { command: "./ship.sh" })).toEqual([]);
  });

  it("stays in the old folder when the user rejects the move", async () => {
    // Regression: the rejected `cd` still moved the gate, so the root's release script pushed unasked.
    await project({
      "package.json": { scripts: { release: "git push --follow-tags" } },
      "apps/api/package.json": { scripts: {} },
    });
    const asked: string[] = [];
    const execute = vi.fn(async () => "Exit code: 0");
    const gated = createRiskyGate({
      cwd: root,
      project: "web",
      channelAllows: async () => false,
      ask: async ({ questions }) => {
        asked.push(questions[0]!.question);
        return { action: "answer", answers: { approve: "reject" } };
      },
      onAnswered: () => {},
      log: () => {},
    }).wrap({ name: "bash", execute } as unknown as AgentTool);
    for (const command of ["cd apps/api && git push", "pnpm release"]) {
      await gated.execute({ command, persist: true }, {} as ToolContext);
    }
    expect(asked).toEqual([
      "Allow the web coder: git push?",
      'Allow the web coder: git push, in the "release" script?',
    ]);
    expect(execute).not.toHaveBeenCalled();
  });
});
