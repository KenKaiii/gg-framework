import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { buildFeatureMapSnapshot } from "./feature-map-checks.js";
import { parseFeatureMapManifest } from "./feature-map-manifest.js";
import {
  createLogReader,
  detectProjectRules,
  groupLogLines,
  readProjectRules,
  ruleChecks,
  type ProjectRule,
} from "./feature-map-rules.js";
import { readFacts, type ProjectModel } from "./feature-map-scan.js";

const AGENTS = `# AGENTS.md
- A new sidecar feature needs a \`generate_handler!\` entry and a typed \`agent.ts\` wrapper that awaits \`waitForReady()\`.
- \`gg-core\` depends only on \`gg-ai\` and owns model and auth logic.
- Rust: spawn children through \`hide_console\`.
- App logs are in \`~/.gg/app.log\`, not \`debug.log\`.
`;

describe("detectProjectRules", () => {
  it("finds each rule with its line and names", () => {
    const rules = detectProjectRules(AGENTS);
    expect(rules.map((r) => r.id)).toEqual(["bridge", "handler", "windows", "models", "log"]);
    expect(rules[0]?.line).toMatch(/^A new sidecar feature/);
    expect(rules.find((r) => r.id === "models")?.names).toEqual(["gg-core", "gg-ai"]);
    expect(rules.find((r) => r.id === "log")?.names).toEqual(["~/.gg/app.log"]);
  });

  it("finds nothing in a project that states no rules", () => {
    expect(detectProjectRules("# Readme\nJust code.\n")).toEqual([]);
  });
});

describe("groupLogLines", () => {
  it("groups recent errors and warnings without ids, numbers or paths", () => {
    const now = Date.parse("2026-10-10T00:00:00Z");
    const text = [
      "[2026-10-09T01:00:00.000Z] [sid=1] [ERROR] [mcp] server 4f3a2b1c crashed at /Users/me/x code=1",
      "[2026-10-09T02:00:00.000Z] [sid=1] [ERROR] [mcp] server 9a8b7c6d crashed at /tmp/y",
      "[2026-10-09T03:00:00.000Z] [sid=1] [INFO] [mcp] fine",
      "[2026-08-01T03:00:00.000Z] [sid=1] [ERROR] [mcp] too old",
    ].join("\n");
    expect(groupLogLines(text, now)).toEqual([
      {
        component: "mcp",
        what: "server N crashed at …",
        level: "ERROR",
        count: 2,
        last: Date.parse("2026-10-09T02:00:00.000Z"),
      },
    ]);
  });
});

describe("ruleChecks", () => {
  let root: string;
  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), "gg-fm-rules-"));
  });
  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  const files: Record<string, string> = {
    "app/agent.ts": `export async function waitForReady() {}\nexport async function getA() {\n  return invoke("cmd_a");\n}\n`,
    "app/Panel.tsx": `export function Panel() { invoke("cmd_a"); }\n`,
    "src-tauri/lib.rs": `#[tauri::command]\nfn cmd_a() {}\n#[tauri::command]\nfn cmd_b() {}\nfn go() {\n  Command::new("git");\n}\ngenerate_handler![cmd_a]\n`,
    "packages/ui/models.ts": `export const M = "claude-opus-4-1";\n`,
    "packages/gg-core/models.ts": `export const M = "claude-opus-4-1";\n`,
  };
  const model = (): ProjectModel => ({
    root,
    files: new Map(Object.entries(files).map(([rel, text]) => [rel, readFacts(rel, text, 1000)])),
    listed: 5,
    truncated: false,
    history: null,
  });
  const manifest = (() => {
    const r = parseFeatureMapManifest(
      JSON.stringify({
        features: [
          {
            id: "panel",
            name: "Panel",
            files: ["app/Panel.tsx"],
            commands: ["cmd_a"],
            logs: ["panel-log"],
          },
          { id: "native", name: "Native", files: ["src-tauri/", "packages/"] },
        ],
        hubs: ["app/agent.ts"],
      }),
    );
    if (!r.ok) throw new Error(r.error);
    return r.value;
  })();

  async function kindsWith(rules: ProjectRule[], log = [] as Parameters<typeof ruleChecks>[2]) {
    const s = await buildFeatureMapSnapshot({
      model: model(),
      manifest,
      now: new Date(),
      ruleActions: (ctx) => ruleChecks(ctx, rules, log),
      explain: () => "",
      buildPrompt: "",
    });
    return Object.fromEntries(
      s.features.map((f) => [
        f.id,
        f.actions
          .filter((a) => a.rule)
          .map((a) => a.kind)
          .sort(),
      ]),
    );
  }

  it("runs only the rules AGENTS.md states, quoting them", async () => {
    expect(await kindsWith([])).toEqual({ panel: [], native: [], "hub:app/agent.ts": [] });
    const all = await kindsWith(detectProjectRules(AGENTS), [
      { component: "panel-log", what: "boom", level: "ERROR", count: 1, last: Date.now() },
    ]);
    expect(all).toEqual({
      panel: ["bypass", "errors", "race"],
      native: ["models", "unwired", "windows"],
      "hub:app/agent.ts": [],
    });
  });

  it("keeps a project's own banned words off screen, quoting its rule", async () => {
    const before = files["app/Panel.tsx"] ?? "";
    files["app/Panel.tsx"] =
      `export function Panel() { invoke("cmd_a"); return <span title="Restart the sidecar" />; }\n`;
    try {
      const rules = detectProjectRules("- UI copy: plain words, never `sidecar` or `IPC`.\n");
      expect(rules).toEqual([
        {
          id: "wording",
          line: "UI copy: plain words, never `sidecar` or `IPC`.",
          file: "CLAUDE.md",
          names: ["sidecar", "IPC"],
        },
      ]);
      expect((await kindsWith(rules)).panel).toEqual(["voice"]);
    } finally {
      files["app/Panel.tsx"] = before;
    }
  });

  it("skips log entries older than the owner's last change", async () => {
    const old = await kindsWith(detectProjectRules(AGENTS), [
      { component: "panel-log", what: "boom", level: "ERROR", count: 1, last: 500 },
    ]);
    expect(old.panel).not.toContain("errors");
  });

  it("reads AGENTS.md and a log's tail", async () => {
    await fs.writeFile(path.join(root, "AGENTS.md"), AGENTS);
    expect((await readProjectRules(root)).length).toBe(5);
    const log = path.join(root, "app.log");
    await fs.writeFile(log, `[${new Date().toISOString()}] [ERROR] [mcp] broke\n`);
    const read = createLogReader();
    expect((await read(log, Date.now()))[0]?.what).toBe("broke");
    expect(await read(path.join(root, "missing.log"), Date.now())).toEqual([]);
  });

  it("reads rules from a CLAUDE.md-only project and quotes that file", async () => {
    expect(await readProjectRules(root)).toEqual([]);
    await fs.writeFile(path.join(root, "CLAUDE.md"), AGENTS);
    const rules = await readProjectRules(root);
    expect(rules.map((r) => r.id)).toEqual(["bridge", "handler", "windows", "models", "log"]);
    expect(rules.every((r) => r.file === "CLAUDE.md")).toBe(true);
    const s = await buildFeatureMapSnapshot({
      model: model(),
      manifest,
      now: new Date(),
      ruleActions: (ctx) => ruleChecks(ctx, rules),
      explain: () => "",
      buildPrompt: "",
    });
    const found = s.features.flatMap((f) => f.actions).filter((a) => a.rule);
    expect(found.length).toBeGreaterThan(0);
    for (const a of found) {
      expect(a.why).toContain("CLAUDE.md rule");
      expect(a.ask).toContain('from CLAUDE.md: "');
      expect(a.ask).not.toContain("AGENTS.md");
    }
  });
});
