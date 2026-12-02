import { spawn } from "node:child_process";
import { detectLanguages } from "@kenkaiiii/gg-engine/internal/core/language-detector.js";
import { stripAnsi } from "@kenkaiiii/gg-engine/internal/core/process-manager.js";
import {
  resolveShell,
  type ResolveShellOpts,
  type ShellResolution,
} from "@kenkaiiii/gg-engine/internal/core/shell.js";
import {
  detectVerifyCommands,
  type VerifyCommand,
} from "@kenkaiiii/gg-engine/internal/core/verify-commands.js";
import { killProcessTree } from "@kenkaiiii/gg-engine/internal/utils/process.js";
import { FixAllGuardError } from "./fix-all-git.js";

// Fix all runs the project's own checks itself after each fix: the agent saying they pass isn't
// enough to commit on. One command at a time, stopping at the first failure.

export const CHECK_TIMEOUT_MS = 15 * 60_000;
export const CHECK_TAIL_BYTES = 8 * 1024;
/** Raw output kept while a command runs; the tail is cut from this. */
const KEEP_BYTES = 64 * 1024;

/** The project's checks, or a FixAllGuardError when it has none a run could rely on. */
export function resolveFixChecks(cwd: string): VerifyCommand[] {
  const commands = detectVerifyCommands(cwd, detectLanguages(cwd));
  if (commands.length === 0) {
    throw new FixAllGuardError(
      "No checks found for this project (no lint, typecheck or test command), so a fix couldn't be checked before it's committed.",
    );
  }
  return commands;
}

export type CheckResult =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly command: string;
      /** The last of its output, colour codes removed. */
      readonly tail: string;
      readonly timedOut: boolean;
      readonly aborted: boolean;
    };

export interface RunChecksOptions {
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
  /** Told before each command starts: its place in the list, and the command. */
  readonly onCommand?: (index: number, command: VerifyCommand) => void;
  readonly shell?: ResolveShellOpts;
}

/** The executable and args one check runs as (Git Bash, bash, or the `cmd` fallback on Windows). */
export function checkSpawn(command: string, opts?: ResolveShellOpts): ShellResolution {
  return resolveShell(command, opts);
}

/** The last `max` bytes of `text`, starting on a whole line where it can. */
export function outputTail(text: string, max = CHECK_TAIL_BYTES): string {
  const clean = stripAnsi(text).replace(/\r\n?/g, "\n").trimEnd();
  if (Buffer.byteLength(clean) <= max) return clean;
  const cut = Buffer.from(clean).subarray(-max).toString("utf8");
  const nl = cut.indexOf("\n");
  return nl >= 0 && nl < cut.length - 1 ? cut.slice(nl + 1) : cut;
}

function runOne(
  cwd: string,
  command: string,
  opts: RunChecksOptions,
): Promise<{ code: number | null; output: string; timedOut: boolean; aborted: boolean }> {
  return new Promise((resolve) => {
    const shell = checkSpawn(command, opts.shell);
    let output = "";
    let timedOut = false;
    let aborted = false;
    const child = spawn(shell.file, shell.args, {
      cwd,
      // Its own process group, so a timeout or Stop takes the whole tree down.
      detached: process.platform !== "win32",
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      // Watch-mode runners (vitest, jest) exit under CI; colour only adds noise.
      env: { ...process.env, CI: "1", FORCE_COLOR: "0", NO_COLOR: "1" },
    });
    const take = (chunk: Buffer): void => {
      output += chunk.toString("utf8");
      if (output.length > KEEP_BYTES * 2) output = output.slice(-KEEP_BYTES);
    };
    child.stdout?.on("data", take);
    child.stderr?.on("data", take);
    const kill = (): void => {
      if (child.pid !== undefined && child.exitCode === null) killProcessTree(child.pid);
    };
    const timer = setTimeout(() => {
      timedOut = true;
      kill();
    }, opts.timeoutMs ?? CHECK_TIMEOUT_MS);
    const onAbort = (): void => {
      aborted = true;
      kill();
    };
    if (opts.signal?.aborted) onAbort();
    else opts.signal?.addEventListener("abort", onAbort, { once: true });
    const done = (code: number | null): void => {
      clearTimeout(timer);
      opts.signal?.removeEventListener("abort", onAbort);
      resolve({ code, output, timedOut, aborted });
    };
    child.on("error", (error) => {
      output += `\n${error.message}`;
      done(null);
    });
    child.on("close", (code) => done(code));
  });
}

/** Run each check in order; the first failure ends it. */
export async function runFixChecks(
  cwd: string,
  commands: readonly VerifyCommand[],
  opts: RunChecksOptions = {},
): Promise<CheckResult> {
  for (const [index, check] of commands.entries()) {
    const { command } = check;
    if (opts.signal?.aborted) {
      return { ok: false, command, tail: "", timedOut: false, aborted: true };
    }
    opts.onCommand?.(index, check);
    const r = await runOne(cwd, command, opts);
    if (r.code === 0 && !r.timedOut && !r.aborted) continue;
    const note = r.timedOut
      ? `\n(stopped after ${Math.round((opts.timeoutMs ?? CHECK_TIMEOUT_MS) / 1000)}s)`
      : "";
    return {
      ok: false,
      command,
      tail: outputTail(r.output + note),
      timedOut: r.timedOut,
      aborted: r.aborted,
    };
  }
  return { ok: true };
}
