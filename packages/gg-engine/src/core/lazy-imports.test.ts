/**
 * Guard: the TypeScript compiler and the Claude agent SDK load on first use
 * (lazy-typescript.ts, claude-code/lazy-sdk.ts). A plain top-level import of
 * either puts about 60 MB / 100 ms and 36 MB / 64 ms back into every daemon
 * and subagent worker at boot, used or not.
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { typescript } from "./lazy-typescript.js";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const HEAVY = ["typescript", "@anthropic-ai/claude-agent-sdk"];

function sources(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "__fixtures__" ? [] : sources(full);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

/** Static imports and re-exports of a heavy package that are not type-only. */
function eagerImports(text: string): string[] {
  const found: string[] = [];
  const statement = /^(import|export)\b([^;]*?)\bfrom\s+"([^"]+)"/gms;
  for (const match of text.matchAll(statement)) {
    const [whole, keyword, clause = "", from = ""] = match;
    if (!HEAVY.includes(from)) continue;
    if (/^\s+type\b/.test(clause)) continue;
    found.push(`${keyword} … from "${from}" (${whole.split("\n").length} lines)`);
  }
  for (const name of HEAVY) {
    if (new RegExp(`^import\\s+"${name}"`, "m").test(text)) found.push(`import "${name}"`);
  }
  return found;
}

describe("packages loaded on first use", () => {
  it("are never imported at the top of a module", () => {
    const problems = sources(SRC).flatMap((file) =>
      eagerImports(fs.readFileSync(file, "utf8")).map(
        (problem) => `${path.relative(SRC, file)}: ${problem}`,
      ),
    );
    expect(problems).toEqual([]);
  });

  it("catches an eager import, and lets type-only ones through", () => {
    expect(eagerImports('import ts from "typescript";')).toHaveLength(1);
    expect(
      eagerImports('import {\n  query,\n  type Query,\n} from "@anthropic-ai/claude-agent-sdk";'),
    ).toHaveLength(1);
    expect(eagerImports('export { query } from "@anthropic-ai/claude-agent-sdk";')).toHaveLength(1);
    expect(eagerImports('import type ts from "typescript";')).toEqual([]);
    expect(
      eagerImports('import type {\n  Query,\n} from "@anthropic-ai/claude-agent-sdk";'),
    ).toEqual([]);
    expect(
      eagerImports('const { query } = await import("@anthropic-ai/claude-agent-sdk");'),
    ).toEqual([]);
  });

  it("hands back the real compiler, the same one each time", () => {
    const ts = typescript();
    expect(typeof ts.createSourceFile).toBe("function");
    expect(ts.SyntaxKind.IfStatement).toBeGreaterThan(0);
    expect(typescript()).toBe(ts);
  });
});
