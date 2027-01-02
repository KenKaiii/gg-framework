import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  riskyAnswer,
  riskyEdit,
  riskySteps,
  splitHeredocs,
  type RiskyStep,
} from "./risky-steps.js";
import { riskyToolCall } from "./risky-tool-call.js";

type Found = RiskyStep | RiskyStep[] | null;
const only = (found: Found) => (Array.isArray(found) ? found[0] : found);
const label = (found: Found) => only(found)?.label;
const kind = (found: Found) => only(found)?.kind;
const riskyCommand = (cmd: string) => only(riskySteps(cmd)) ?? null;
const labels = (cmd: string) => riskySteps(cmd).map((s) => s.label);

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

  it("asks when -w stands before the package (pnpm) but not for npm's workspace name", () => {
    expect(label(riskyCommand("pnpm add -w zod"))).toContain("zod");
    expect(label(riskyCommand("pnpm -w add zod"))).toContain("zod");
    expect(riskyCommand("npm install -w app")).toBeNull();
    expect(riskyCommand("npm install --workspace app")).toBeNull();
    expect(label(riskyCommand("npm install -w app zod"))).toBe("installing zod (npm install)");
  });

  it("names upgrades, with or without a package", () => {
    for (const [c, said] of [
      ["npm update", "upgrading packages (npm update)"],
      ["npm update lodash", "upgrading lodash (npm update)"],
      ["npm -w app up", "upgrading packages (npm up)"],
      ["npm audit fix --force", "upgrading packages (npm audit fix)"],
      ["pnpm up -r --latest", "upgrading packages (pnpm up)"],
      ["pnpm -w up zod", "upgrading zod (pnpm up)"],
      ["pnpm --filter app update zod", "upgrading zod (pnpm update)"],
      ["pnpm recursive update", "upgrading packages (pnpm update)"],
      ["pnpm audit --fix", "upgrading packages (pnpm audit --fix)"],
      ["yarn upgrade", "upgrading packages (yarn upgrade)"],
      ["yarn workspace app up react", "upgrading react (yarn up)"],
      ["yarn upgrade --dry-run", "upgrading packages (yarn upgrade)"],
      ["bun update", "upgrading packages (bun update)"],
      ["npx npm-check-updates@latest -u", "upgrading packages (npm-check-updates -u)"],
      ["pnpm dlx npm-check-updates --upgrade", "upgrading packages (npm-check-updates -u)"],
      ["ncu -ui", "upgrading packages (npm-check-updates -u)"],
      ["pip install -U -r requirements.txt", "upgrading packages (pip install --upgrade)"],
      ["pip install -U requests", "installing requests (pip install)"],
      ["uv lock --upgrade", "upgrading packages (uv lock --upgrade)"],
      ["uv lock --upgrade-package httpx", "upgrading packages (uv lock --upgrade)"],
      ["uv sync -U", "upgrading packages (uv sync --upgrade)"],
      ["poetry update", "upgrading packages (poetry update)"],
      ["cargo update -p serde --precise 1.0.1", "upgrading serde (cargo update)"],
      ["go get -u ./...", "upgrading packages (go get -u)"],
      ["go get -u=patch github.com/x/y", "upgrading github.com/x/y (go get -u)"],
      ["gem update", "upgrading packages (gem update)"],
      ["bundle update rails", "upgrading rails (bundle update)"],
      ["brew upgrade", "upgrading packages (brew upgrade)"],
      ["cd app && npm update && npm test", "upgrading packages (npm update)"],
    ] as const) {
      expect(label(riskyCommand(c)), c).toBe(said);
      expect(kind(riskyCommand(c)), c).toBe("install");
    }
  });

  it("lets checking for upgrades, previews and lookalikes through", () => {
    for (const c of [
      "npm outdated",
      "pnpm outdated -r",
      "npm audit",
      "pnpm audit",
      "npm update --dry-run",
      "npm audit fix --dry-run",
      "npm run update",
      "pnpm run up",
      "pnpm supabase migration up",
      "yarn workspace app run up",
      "npx npm-check-updates",
      "npx prisma migrate dev",
      "pip list --outdated",
      "uv lock",
      "uv lock --upgrade --dry-run",
      "uv sync --frozen",
      "poetry show --outdated",
      "cargo update --dry-run",
      "go list -u -m all",
      "go get ./...",
      "bundle install",
      "bundle outdated",
      "brew update",
      "brew outdated",
    ]) {
      expect(riskyCommand(c), c).toBeNull();
    }
  });
});

describe("tools that run or release for you", () => {
  it("looks past npx, uv run and the like, and knows release tools push", () => {
    expect(labels("uv run git push")).toEqual(["git push"]);
    expect(labels("pnpm exec -- git push")).toEqual(["git push"]);
    expect(labels("npx np@latest minor")).toEqual(["git push (by np)"]);
    expect(labels("npx lerna version --no-push && release-it --dry-run")).toEqual([]);
    expect(labels("python3 -c 'import os; os.system(\"git push\")'")).toEqual(["git push"]);
  });

  it("doesn't take a word every object has for a tool", () => {
    // Regression: `constructor` at the start of a line read as a release tool.
    expect(labels("constructor(private readonly root: string)")).toEqual([]);
  });

  it("leaves built output alone", () => {
    expect(labels("echo '{}' > dist/package.json")).toEqual([]);
    expect(labels("echo '{}' > web/package.json")).toHaveLength(1);
  });
});

describe("every step on a command line", () => {
  it("names each one, so allowing installs never lets a push through", () => {
    expect(labels("pnpm add zod && git push")).toEqual(["installing zod (pnpm add)", "git push"]);
    expect(labels("git push; git push --tags")).toEqual(["git push"]);
  });

  it("finds steps behind shell keywords, wrappers, comments and line breaks", () => {
    for (const c of [
      'bash -lc "git push"',
      "if pnpm test; then git push; fi",
      "for b in a b; do git push origin $b; done",
      "{ git push; }",
      "! git push",
      "timeout 60 git push",
      "sudo -u deploy git push",
      "# don't skip this\ngit push",
      "git \\\n  push",
      "find . -maxdepth 0 -exec git push \\;",
      "cat > go.sh <<'EOF'\ngit push\nEOF\nbash go.sh",
      "cat > go.sh <<'EOF'\n#!/bin/sh\ngit push\nEOF\nchmod +x go.sh && ./go.sh",
    ]) {
      expect(labels(c), c).toEqual(["git push"]);
    }
  });

  it("doesn't read a redirect as a package", () => {
    for (const c of [
      "npm install 2>&1 | tail -5",
      "pnpm install > /tmp/log.txt",
      "npm ci &> /tmp/log.txt",
      "yarn install < /dev/null",
    ]) {
      expect(labels(c), c).toEqual([]);
    }
  });
});

describe("other package managers", () => {
  it("names installs, upgrades and removals", () => {
    for (const [c, said] of [
      ["sudo apt-get -y install jq", "installing jq (apt-get install)"],
      ["apt upgrade -y", "upgrading packages (apt upgrade)"],
      ["dnf update", "upgrading packages (dnf update)"],
      ["apk add curl", "installing curl (apk add)"],
      ["pacman -Syu", "upgrading packages (pacman -S)"],
      ["pipx install ruff", "installing ruff (pipx install)"],
      ["pipx upgrade-all", "upgrading packages (pipx upgrade-all)"],
      ["uv tool install ruff", "installing ruff (uv tool install)"],
      ["conda install -n web numpy", "installing numpy (conda install)"],
      ["composer require monolog/monolog", "installing monolog/monolog (composer require)"],
      ["composer update", "upgrading packages (composer update)"],
      ["flutter pub add http", "installing http (flutter pub add)"],
      ["pod update", "upgrading packages (pod update)"],
      ["deno add npm:zod", "installing npm:zod (deno add)"],
      ["winget install Git.Git", "installing Git.Git (winget install)"],
      ["pip3.12 install rich", "installing rich (pip3.12 install)"],
      ["bun a zod", "installing zod (bun a)"],
      ["npm uninstall zod", "removing zod (npm uninstall)"],
      ["pnpm remove zod", "removing zod (pnpm remove)"],
      ["poetry remove flask", "removing flask (poetry remove)"],
      ["npm pkg set dependencies.zod=4", "changing dependencies in package.json (npm pkg set)"],
    ] as const) {
      expect(labels(c), c).toEqual([said]);
    }
  });

  it("lets restores, lists and searches through", () => {
    for (const c of [
      "apt-get update",
      "apt list --upgradable",
      "pacman -Ss jq",
      "composer install",
      "pod install",
      "pipenv install",
      "uv tool list",
      "uv run pytest",
      "deno install",
      "swift package resolve",
      "npm pkg get dependencies",
      "npm pkg set scripts.build=tsc",
      "pnpm run remove",
    ]) {
      expect(labels(c), c).toEqual([]);
    }
  });
});

describe("shell changes to dependency and .env files", () => {
  const PKG = "changing dependencies in package.json";

  it("asks however the file is changed", () => {
    for (const [c, said] of [
      ["echo KEY=1 >> .env", "editing .env"],
      ["echo KEY=1>>.env", "editing .env"],
      ["printf 'A=1' > app/.env.local", "editing .env.local"],
      ["cat > .env <<'EOF'\nA=1\nEOF", "editing .env"],
      ["echo A=1 | tee -a .env", "editing .env"],
      ["cp .env.example .env", "editing .env"],
      ["cp ../other/.env .", "editing .env"],
      ["rm -f .env", "editing .env"],
      ["mv /tmp/new.json package.json", PKG],
      ["jq '.a=1' package.json > /tmp/p && mv /tmp/p package.json", PKG],
      ["sed -i '' 's/1/2/' package.json", PKG],
      ["sed -Ei.bak 's/1/2/' requirements.txt", "editing requirements.txt"],
      ["perl -pi -e 's/1/2/' go.mod", "editing go.mod"],
      ["curl -s https://x.dev/env -o .env", "editing .env"],
      ["for f in package.json apps/web/package.json; do sed -i 's/1/2/' \"$f\"; done", PKG],
      ["F=package.json; sed -i 's/1/2/' $F", PKG],
      ["find . -name package.json -exec sed -i 's/1/2/' {} +", PKG],
      ["find . -name package.json | xargs sed -i 's/1/2/'", PKG],
      ["node -e \"require('fs').writeFileSync('package.json', '{}')\"", PKG],
      ["python3 -c \"open('.env','a').write('A=1')\"", "editing .env"],
      [
        "python3 - <<'EOF'\nfrom pathlib import Path\nPath('app/.env').write_text('A=1')\nEOF",
        "editing .env",
      ],
      [
        "python3 - <<'EOF'\nimport json\np='package.json'\nd=json.load(open(p))\njson.dump(d, open(p,'w'))\nEOF",
        PKG,
      ],
      [
        "node -e \"const fs=require('fs');const p=JSON.parse(fs.readFileSync('package.json'));fs.writeFileSync('package.json',JSON.stringify(p))\"",
        PKG,
      ],
      [
        "cat > /tmp/fix.py <<'EOF'\nopen('go.mod','w').write('x')\nEOF\npython3 /tmp/fix.py",
        "editing go.mod",
      ],
    ] as const) {
      expect(labels(c), c).toEqual([said]);
    }
    expect(riskySteps("echo KEY=1 >> .env")[0]?.kind).toBe("env");
    expect(riskySteps("sed -i 's/1/2/' package.json")[0]?.kind).toBe("deps");
  });

  it("lets reading them, and writing anything else, through", () => {
    for (const c of [
      "cat .env",
      "source .env && pnpm dev",
      "grep zod package.json",
      "sed -n 1,20p package.json",
      "sed 's/1/2/' package.json",
      "cp package.json /tmp/backup.json",
      "git diff package.json > /tmp/deps.diff",
      "jq .version package.json",
      "echo .env >> .gitignore",
      "cp .env.example .env.sample",
      "rm -rf dist node_modules",
      "sed -i 's/a/b/' src/index.ts",
      "ls | xargs rm -f",
      "node -p \"require('./package.json').version\"",
      "node -e \"process.stdout.write(require('./package.json').version)\"",
      "python3 - <<'EOF'\nimport json\nprint(json.load(open('package.json'))['name'])\nEOF",
      "python3 - <<'EOF'\nopen('src/a.py','w').write('x')\nEOF",
      // Regression: scripts that only read package.json, then wrote another file, asked.
      "python3 - <<'EOF'\nimport json\nv=json.load(open('package.json'))['version']\nopen('src/v.ts','w').write(v)\nEOF",
      "python3 - <<'EOF'\nfrom pathlib import Path\nv=Path('app/package.json').read_text()\nPath('v.txt').write_text(v)\nEOF",
      "node -e \"const p=require('./package.json');require('fs').writeFileSync('v.txt',p.version)\"",
      "echo '{}' > /tmp/probe/package.json",
      "cat > notes.md <<'EOF'\nPut KEY in '.env', then write(it) down\nEOF",
      "echo 'a > .env'",
    ]) {
      expect(labels(c), c).toEqual([]);
    }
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
    expect(splitHeredocs("cat <<A <<B\n1\nA\n2\nB\necho done").rest).toBe("cat <<A <<B\necho done");
    expect(splitHeredocs("echo $((1<<2))").rest).toBe("echo $((1<<2))");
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
    expect(await riskyToolCall("bash", { command: "npm test" }, dir)).toEqual([]);
    expect(await riskyToolCall("read", { file_path: ".env" }, dir)).toEqual([]);
    expect(label(await riskyToolCall("write", { file_path: ".env", content: "A=1" }, dir))).toBe(
      "editing .env",
    );
    const bump = { old_text: '"version": "1.0.0"', new_text: '"version": "1.1.0"' };
    expect(await riskyToolCall("edit", { file_path: "package.json", edits: [bump] }, dir)).toEqual(
      [],
    );
    expect(await riskyToolCall("edit", { file_path: "package.json", ...bump }, dir)).toEqual([]);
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
    expect(await riskyToolCall("edit", { file_path: "src/a.ts", edits: [span] }, dir)).toEqual([]);
    // A preview command runs too, so it can't be a way round the check.
    expect(label(await riskyToolCall("live_preview", { run: "git push" }, dir))).toBe("git push");
    expect(await riskyToolCall("live_preview", { url: "localhost:3000" }, dir)).toEqual([]);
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
