import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  assignFeatures,
  createFeatureMapScanner,
  fileHistory,
  parseHistory,
  packageEntries,
  readFacts,
  resolveImport,
  worstJsFunction,
  worstRustFunction,
  UNCHARTED,
  type ProjectModel,
} from "./feature-map-scan.js";
import { parseFeatureMapManifest, type FeatureMapManifest } from "./feature-map-manifest.js";

let root: string;
beforeEach(async () => {
  root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "gg-fm-scan-")));
});
afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

async function put(rel: string, content: string): Promise<void> {
  await fs.mkdir(path.dirname(path.join(root, rel)), { recursive: true });
  await fs.writeFile(path.join(root, rel), content);
}
function git(...args: string[]): string {
  return execFileSync("git", ["-c", "user.email=t@example.com", "-c", "user.name=t", ...args], {
    cwd: root,
    encoding: "utf8",
  });
}
function manifest(value: unknown): FeatureMapManifest {
  const result = parseFeatureMapManifest(JSON.stringify(value));
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

describe("createFeatureMapScanner", () => {
  it("says why a folder outside Git can't be mapped", async () => {
    const result = await createFeatureMapScanner().scan(root);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/isn't a Git repository/);
  });

  it("reads source files once, then re-reads only the file that changed", async () => {
    git("init", "-q");
    await put("src/a.ts", "export function alpha() {\n  if (x) return 1;\n}\n");
    await put("src/b.ts", "export const beta = 2;\n");
    await put("README.md", "# not source\n");
    await put("dist/out.js", "generated();\n");
    git("add", ".");
    git("commit", "-qm", "init");

    const scanner = createFeatureMapScanner();
    const first = await scanner.scan(root);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect([...first.model.files.keys()].sort()).toEqual(["src/a.ts", "src/b.ts"]);
    expect(first.model.history?.touches.get("src/a.ts")).toHaveLength(1);
    expect(scanner.reads).toBe(2);

    // Nothing changed: a second pass only stats.
    await scanner.scan(root);
    expect(scanner.reads).toBe(2);

    await put("src/a.ts", "export function alpha() {\n  if (x && y) return 1;\n}\n// TODO\n");
    const touched = await scanner.touch([path.join(root, "src/a.ts")]);
    expect(scanner.reads).toBe(3);
    expect(touched.ok && touched.model.files.get("src/a.ts")?.todos).toBe(1);

    // A new file the agent wrote, and a path outside the project.
    await put("src/c.ts", "export const gamma = 3;\n");
    const added = await scanner.touch(["src/c.ts", "../elsewhere.ts", "/etc/hosts"]);
    expect(scanner.reads).toBe(4);
    expect(added.ok && added.model.files.has("src/c.ts")).toBe(true);

    // After a shell command: a sweep stats everything and reads the changed file only.
    await fs.rm(path.join(root, "src/b.ts"));
    const swept = await scanner.sweep();
    expect(scanner.reads).toBe(4);
    expect(swept.ok && swept.model.files.has("src/b.ts")).toBe(false);
  });
});

describe("readFacts", () => {
  it("measures shape, exports, imports and copy-paste windows", () => {
    const body = Array.from(
      { length: 14 },
      (_, i) => `  const value${i} = compute(${i}, "some longer text here");`,
    ).join("\n");
    const facts = readFacts(
      "src/x.ts",
      `import { y } from "./y.js";\nimport "./x.css";\nexport function helperOne() {\n${body}\n}\nexport const two = 2;\n// FIXME later\nconst m = "claude-opus-4-1";\n`,
    );
    expect(facts.lang).toBe("js");
    expect(facts.exports).toEqual(["helperOne", "two"]);
    expect(facts.imports).toEqual(["./y.js", "./x.css"]);
    expect(facts.helpers).toEqual(["helperOne"]);
    expect(facts.todos).toBe(1);
    expect(facts.modelIds).toEqual(["claude-opus-4-1"]);
    expect(facts.windows.length).toBeGreaterThan(0);
    expect(facts.idents?.has("compute")).toBe(true);
  });

  it("reads CSS rules with their line, light theme and offences", () => {
    const facts = readFacts(
      "src/a.css",
      `:root { --space-2: 4px; }\n.card {\n  color: #fff;\n  z-index: 5;\n  animation: spin 1s infinite;\n}\n:root[data-theme="light"] .card { color: #000; }\n.btn:hover { outline: none; padding: 4px 8px; }\n`,
    );
    const rules = facts.css ?? [];
    expect(rules.map((r) => [r.selector, r.line])).toEqual([
      [":root", 1],
      [".card", 2],
      [':root[data-theme="light"] .card', 7],
      [".btn:hover", 8],
    ]);
    expect(rules[1]).toMatchObject({ literalColor: true, rawZ: true, endless: true, light: false });
    expect(rules[2]?.light).toBe(true);
    expect(rules[3]).toMatchObject({ outlineNone: true, rawSpace: 1, targets: ["btn"] });
    expect(facts.tokens).toEqual(["--space-"]);
  });

  it("counts a button named by text inside a child element as named", () => {
    const ui = readFacts(
      "src/J.tsx",
      `export function J() { return <><button onClick={a}>\n  <ArrowDown />\n  <span>You have new chats</span>\n</button><button onClick={b}><svg viewBox="0 0 24 24"><title>x</title><path d="M1 1" /></svg></button><button onClick={c}><span className="icon"></span></button></>; }\n`,
    );
    expect(ui.ui?.unnamedButtons).toBe(2);
  });

  it("reads UI, bridge and Rust facts", () => {
    const ui = readFacts(
      "src/P.tsx",
      `import { Modal } from "./Modal";\nexport function P() { return <div className="modal x"><button onClick={go}><Icon /></button><span title="The sidecar died" /><i title="Saved undefined files" /><b style={{ color: "#fff" }} /><b style={{ color: tone, width: w }} /></div>; }\nsetInterval(tick, 10);\n`,
    );
    expect(ui.ui).toMatchObject({
      unnamedButtons: 1,
      intervalNoPause: true,
      // Only a placeholder value is wrong on any screen; a project bans its own words in AGENTS.md.
      jargon: ["Saved undefined files"],
      // A fixed colour belongs in CSS; a calculated one is fine inline.
      inlineStyles: 1,
    });
    expect(ui.ui?.shown).toContain("The sidecar died");
    expect(ui.ui?.importedNames).toContain("Modal");
    expect(ui.ui?.literalClasses).toEqual(["modal", "x"]);

    const bridge = readFacts(
      "src/agent.ts",
      `export async function waitForReady() {}\nexport async function getA() {\n  await waitForReady();\n  return invoke("cmd_a");\n}\nexport async function getB() {\n  return invoke("cmd_b");\n}\n`,
    );
    expect(bridge.definesReady).toBe(true);
    expect(bridge.wrappers).toEqual([
      { name: "getA", commands: ["cmd_a"], ready: true },
      { name: "getB", commands: ["cmd_b"], ready: false },
    ]);

    const rs = readFacts(
      "src/lib.rs",
      `#[tauri::command]\npub(crate) async fn cmd_a() {}\nfn run() {\n  let c = Command::new("git");\n}\ntauri::generate_handler![commands::cmd_a, other]\n#[cfg(test)]\nmod tests {}\n`,
    );
    expect(rs.rustCommands).toEqual(["cmd_a"]);
    expect(rs.rustHandler).toEqual(["cmd_a", "other"]);
    expect(rs.rustSpawns).toEqual([4]);
    expect(rs.hasTestModule).toBe(true);
  });

  it("counts branches per function, not per file, and skips strings, comments and linked TODOs", () => {
    const ifs = (n: number) =>
      Array.from({ length: n }, (_, i) => `  if (x === ${i}) y++;`).join("\n");
    const text = `// if if if && ||\nconst s = "if (a && b) || c ? d : e";\nexport function small(x: number) {\n${ifs(3)}\n}\nexport const busy = (x: number, a: boolean, b: boolean, c: boolean) => {\n${ifs(4)}\n  const ok = a && b && c;\n  const any = a || b;\n  return ok ? 1 : any ?? 2;\n  function inner() {\n${ifs(20)}\n  }\n};\n// TODO(#12) tracked\n// TODO: see https://x.y/1\n// TODO later\n`;
    expect(worstJsFunction(text, "src/a.ts")).toEqual({ branches: 20, name: "inner", line: 16 });
    const facts = readFacts("src/a.ts", text);
    expect(facts.branches).toBe(20);
    expect(facts.worstFn).toBe("inner");
    expect(facts.todos).toBe(1);
    // busy: 4 ifs, one run of &&, one ||, one ?: and one ?? → 8, nested inner on its own.
    expect(worstJsFunction(text.replace(ifs(20), ""), "src/a.ts")).toMatchObject({
      branches: 8,
      name: "busy",
    });
    expect(
      worstRustFunction(
        `fn a() { if x { } }\n// if if if\nfn b(v: u8) -> u8 {\n  let s = "if if";\n  match v {\n    0 => 1,\n    1 => 2,\n    _ => 3,\n  }\n}\n`,
      ),
    ).toEqual({ branches: 2, name: "b", line: 3 });
  });

  it("reads what a package.json publishes", () => {
    expect(
      packageEntries(
        JSON.stringify({
          main: "./dist/index.js",
          bin: { tool: "bin/tool.js" },
          exports: {
            ".": { import: "./dist/index.js", types: "./dist/index.d.ts" },
            "./ui/*": "./dist/ui/*.js",
          },
          name: "x",
        }),
      ),
    ).toEqual(["./dist/index.js", "bin/tool.js", "./dist/index.d.ts", "./dist/ui/*.js"]);
  });

  it("collects the module names a test imports or mocks", () => {
    const t = readFacts("src/a.test.ts", `import { a } from "./alpha.js";\nvi.mock("../beta");\n`);
    expect(t.testStems).toEqual(["alpha", "beta"]);
    expect(t.exports).toEqual([]);
  });
});

describe("history", () => {
  it("follows renames, counts fixes and notes when AI models first co-authored", () => {
    const day = 86_400_000;
    const now = Date.parse("2026-10-10T00:00:00Z");
    const iso = (d: number) => new Date(now - d * day).toISOString();
    const out = [
      `\x1e${iso(1)}\x1ffix: crash\n\nCo-Authored-By: Claude Opus 9 <x@y>\x1f\nM\tsrc/new.ts\n`,
      `\x1e${iso(5)}\x1frename\x1f\nR100\tsrc/old.ts\tsrc/new.ts\n`,
      `\x1e${iso(40)}\x1ffix: older\n\nCo-Authored-By: Claude Opus 9 <x@y>\x1f\nM\tsrc/old.ts\nM\tsrc/other.ts\n`,
    ].join("");
    const h = parseHistory(out, "abc", now);
    expect(h.touches.get("src/new.ts")).toHaveLength(3);
    expect(h.modelsFirstSeen.get("Claude Opus 9")).toBe(now - 40 * day);
    const fh = fileHistory(h, "src/new.ts", now);
    expect(fh).toMatchObject({ commits: 3, recent: 2, changes90: 3, fixes90: 2 });
    // Evidence after a point in time only.
    expect(fileHistory(h, "src/new.ts", now, now - 3 * day)?.fixes90).toBe(1);
  });
});

describe("assignFeatures", () => {
  function modelOf(files: Record<string, string>): ProjectModel {
    return {
      root,
      files: new Map(Object.entries(files).map(([rel, text]) => [rel, readFacts(rel, text)])),
      listed: Object.keys(files).length,
      truncated: false,
      history: null,
    };
  }

  it("places listed files, hubs, imported helpers and Uncharted leftovers", () => {
    const model = modelOf({
      "src/App.tsx": `import "./a/Panel";\n`,
      "src/a/Panel.tsx": `import { h } from "../shared/helper.js";\nimport "./Panel.css";\n`,
      "src/a/Panel.css": `.p {}`,
      "src/shared/helper.ts": `export const h = 1;\n`,
      "src/a/Panel.test.tsx": `import "./Panel";\n`,
      "src/lonely.ts": `export const z = 1;\n`,
      "mockups/demo.js": `x();\n`,
      "package.json": `{}`,
    });
    const a = assignFeatures(
      model,
      manifest({
        features: [{ id: "panel", name: "Panel", files: ["src/a/"] }],
        hubs: ["src/App.tsx", "src/missing.ts"],
        ignore: ["mockups/"],
      }),
    );
    expect(a.features.get("panel")).toEqual([
      "src/a/Panel.tsx",
      "src/a/Panel.css",
      "src/shared/helper.ts",
    ]);
    expect([...a.hubs.values()]).toEqual(["src/App.tsx"]);
    expect(a.features.get(UNCHARTED)).toEqual(["src/lonely.ts"]);
    expect(a.owners.has("mockups/demo.js")).toBe(false);
    expect(a.owners.has("src/a/Panel.test.tsx")).toBe(false);
  });

  it("resolves TS ESM .js specifiers to .ts files", () => {
    const known = new Set(["src/a/b.ts", "src/c/index.tsx"]);
    expect(resolveImport("src/a/x.ts", "./b.js", known)).toBe("src/a/b.ts");
    expect(resolveImport("src/a/x.ts", "../c", known)).toBe("src/c/index.tsx");
    expect(resolveImport("src/a/x.ts", "react", known)).toBeNull();
  });
});
