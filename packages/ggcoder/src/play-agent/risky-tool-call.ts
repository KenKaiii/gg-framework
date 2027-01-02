import fs from "node:fs/promises";
import path from "node:path";
import { folderAfter, savedSteps } from "./risky-scripts.js";
import { distinct, guardedFile, riskyEdit, type RiskyStep, riskySteps } from "./risky-steps.js";

/** The tools whose calls are checked: every one that can run a command or change a file. */
export const RISKY_TOOLS: ReadonlySet<string> = new Set(["bash", "edit", "write", "live_preview"]);

interface TextEdit {
  old_text?: unknown;
  new_text?: unknown;
  replace_all?: unknown;
}

/** An edit list applied as plain text, or null when it can't be (spans, no match). */
function applied(before: string | null, edits: unknown): string | null {
  if (before === null || !Array.isArray(edits)) return null;
  let text = before;
  for (const e of edits as TextEdit[]) {
    if (typeof e?.old_text !== "string" || e.old_text === "") return null;
    const next = typeof e.new_text === "string" ? e.new_text : "";
    if (!text.includes(e.old_text)) return null;
    text =
      e.replace_all === true
        ? text.split(e.old_text).join(next)
        : text.replace(e.old_text, () => next);
  }
  return text;
}

async function readOrNull(file: string): Promise<string | null> {
  try {
    return await fs.readFile(file, "utf8");
  } catch {
    return null;
  }
}

type Args = Record<string, unknown>;

function editTargets(args: Args): { file: string; edits: unknown }[] {
  const targets: { file: string; edits: unknown }[] = [];
  if (typeof args.file_path === "string") {
    const flat = typeof args.old_text === "string" ? [args] : args.edits;
    targets.push({ file: args.file_path, edits: flat });
  }
  if (Array.isArray(args.files)) {
    for (const f of args.files as Args[]) {
      if (typeof f?.file_path === "string") targets.push({ file: f.file_path, edits: f.edits });
    }
  }
  if (!args.file_path && !args.files && Array.isArray(args.edits)) {
    for (const e of args.edits as Args[]) {
      if (typeof e?.file_path === "string")
        targets.push({ file: e.file_path, edits: e.edits ?? [e] });
    }
  }
  return targets;
}

/**
 * The risky steps a tool call takes in `cwd`; none for a tool or a call that is
 * safe. `shellDir` is where a shell kept between calls has moved to.
 */
export async function riskyToolCall(
  name: string,
  args: unknown,
  cwd: string,
  shellDir = cwd,
): Promise<RiskyStep[]> {
  const a = (args && typeof args === "object" ? args : {}) as Args;
  const commands =
    name === "bash" ? [a.command] : name === "live_preview" ? [a.run, a.rebuild] : [];
  if (commands.length > 0) {
    const dir = name === "bash" ? shellDir : cwd;
    const found = commands.map(async (c) =>
      typeof c === "string" ? [...riskySteps(c), ...(await savedSteps(c, dir, cwd))] : [],
    );
    return distinct((await Promise.all(found)).flat());
  }
  const found: RiskyStep[] = [];
  if (name === "write" && typeof a.file_path === "string" && guardedFile(a.file_path)) {
    const file = path.resolve(cwd, a.file_path);
    const after = typeof a.content === "string" ? a.content : null;
    found.push(...[riskyEdit(file, await readOrNull(file), after) ?? []].flat());
  }
  if (name === "edit") {
    for (const { file: rel, edits } of editTargets(a)) {
      if (!guardedFile(rel)) continue;
      const file = path.resolve(cwd, rel);
      const before = await readOrNull(file);
      found.push(...[riskyEdit(file, before, applied(before, edits)) ?? []].flat());
    }
  }
  return distinct(found);
}

export interface RiskyCalls {
  check: (name: string, args: unknown) => Promise<RiskyStep[]>;
  /** Runs a call that may go ahead; a refused `cd` never gets here, so it moves nothing. */
  run: <T>(name: string, args: unknown, execute: () => T | Promise<T>) => Promise<T>;
}

/** The command a bash call runs in the shell kept between calls, or null. */
function keptCommand(name: string, args: unknown): string | null {
  const { command, persist, run_in_background: background } = (args ?? {}) as Args;
  const kept = name === "bash" && persist === true && background !== true;
  return kept && typeof command === "string" ? command : null;
}

/** `riskyToolCall` for one session, following a kept shell from folder to folder. */
export function riskyCalls(cwd: string): RiskyCalls {
  let kept = cwd;
  return {
    check: (name, args) =>
      riskyToolCall(name, args, cwd, keptCommand(name, args) === null ? cwd : kept),
    run: async (name, args, execute) => {
      const result = await execute();
      const command = keptCommand(name, args);
      // bash answers "Error: …" when its own guards refuse a command, which then never ran.
      const refused = typeof result === "string" && result.startsWith("Error: ");
      if (command !== null && !refused) kept = await folderAfter(command, kept);
      return result;
    },
  };
}
