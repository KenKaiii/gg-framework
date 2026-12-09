/**
 * The bundled `ui-design` skill ships two Node scripts the agent runs on its own
 * output. They must flag the default look, stay quiet on clean work, and measure
 * contrast exactly, or the skill's verify step reports a pass it never earned.
 */
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPTS = path.resolve(HERE, "../../assets/skills/ui-design/scripts");
const FIXTURES = path.join(HERE, "__fixtures__", "ui-design");

interface Finding {
  rule: string;
  tier: "FAIL" | "REFLEX";
  kept: boolean;
}
interface LintResult {
  findings: Finding[];
  fail: number;
  reflex: number;
  kept: number;
  summary: string;
}

function run(script: string, args: string[]): { status: number | null; stdout: string } {
  const result = spawnSync(process.execPath, [path.join(SCRIPTS, script), ...args], {
    cwd: FIXTURES,
    encoding: "utf8",
  });
  return { status: result.status, stdout: result.stdout };
}

function lint(...files: string[]): LintResult {
  return JSON.parse(run("slop-lint.mjs", [...files, "--json"]).stdout) as LintResult;
}

const rulesOf = (result: LintResult) => new Set(result.findings.map((f) => f.rule));

describe("ui-design slop-lint", () => {
  it("flags the default look in plain CSS and HTML", () => {
    const result = lint("slop.html");
    for (const rule of [
      "literal-color",
      "focus-visible",
      "outline-none",
      "reduced-motion",
      "spent-accent",
      "grey-white-blue",
      "purple-blue-gradient",
      "gradient-text",
      "glass-blur",
      "eyebrow",
      "hover-lift",
      "transition-all",
      "default-font",
      "pure-surface",
      "tint-on-tint",
      "italic-heading",
      "middot-join",
      "arrow-link",
      "emoji-icon",
    ]) {
      expect(rulesOf(result), rule).toContain(rule);
    }
    expect(run("slop-lint.mjs", ["slop.html"]).status).toBe(1);
  });

  it("reads Tailwind class strings in JSX", () => {
    const result = lint("slop.jsx");
    for (const rule of [
      "literal-color",
      "outline-none",
      "reduced-motion",
      "spent-accent",
      "grey-white-blue",
      "purple-blue-gradient",
      "gradient-text",
      "glass-blur",
      "hover-lift",
      "transition-all",
      "default-font",
      "pure-surface",
      "tint-on-tint",
      "italic-heading",
      "arrow-link",
      "emoji-icon",
    ]) {
      expect(rulesOf(result), rule).toContain(rule);
    }
  });

  it("names the cream-and-terracotta and near-black-with-neon palettes", () => {
    expect(rulesOf(lint("cream.css"))).toEqual(new Set(["cream-terracotta"]));
    expect(rulesOf(lint("dark-neon.css"))).toEqual(new Set(["dark-neon"]));
  });

  it("reports nothing on a clean file and exits 0", () => {
    const { status, stdout } = run("slop-lint.mjs", ["clean.html"]);
    expect(stdout.trim()).toBe("slop-lint: 0 fail · 0 reflex (0 kept) · 1 files");
    expect(status).toBe(0);
  });

  it("turns a REFLEX into a kept finding when a keep comment gives a reason", () => {
    const result = lint("kept.css");
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0]).toMatchObject({ rule: "spent-accent", tier: "REFLEX", kept: true });
    expect(result.summary).toBe("slop-lint: 0 fail · 1 reflex (1 kept) · 1 files");
    expect(run("slop-lint.mjs", ["kept.css"]).status).toBe(0);
  });
});

describe("ui-design contrast", () => {
  it("measures #777 on #fff as a 4.48:1 normal-text failure", () => {
    const { status, stdout } = run("contrast.mjs", ["#777", "#fff"]);
    expect(stdout).toContain("#777 on #fff = 4.48:1");
    expect(stdout).toContain("normal FAIL · large PASS");
    expect(status).toBe(1);
  });

  it("never rounds a failing ratio up to a pass", () => {
    // #767676 on white is the classic 4.54:1 pass; one step lighter fails.
    expect(run("contrast.mjs", ["#767676", "#fff"]).status).toBe(0);
    expect(run("contrast.mjs", ["#777777", "#ffffff"]).status).toBe(1);
  });

  it("resolves tokens per theme in --scan mode", () => {
    const clean = run("contrast.mjs", ["--scan", "clean.html"]);
    expect(clean.stdout).toMatch(/contrast: [1-9]\d* pair\(s\) checked, 0 below 4\.5:1/);
    expect(clean.status).toBe(0);
    const slop = run("contrast.mjs", ["--scan", "slop.html"]);
    expect(slop.stdout).toContain(".badge");
    expect(slop.status).toBe(1);
  });
});
