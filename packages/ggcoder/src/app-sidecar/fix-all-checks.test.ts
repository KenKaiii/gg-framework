import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { VerifyCommand } from "@kenkaiiii/gg-engine/internal/core/verify-commands.js";
import {
  CHECK_TAIL_BYTES,
  checkSpawn,
  outputTail,
  resolveFixChecks,
  runFixChecks,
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
  it("uses the project's detected verify commands", () => {
    fs.writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({ scripts: { lint: "eslint .", test: "vitest run" } }),
    );
    fs.writeFileSync(path.join(dir, "pnpm-lock.yaml"), "");
    fs.writeFileSync(path.join(dir, "index.js"), "1;\n");
    expect(resolveFixChecks(dir).map((c) => c.command)).toEqual(["pnpm lint", "pnpm test"]);
  });

  it("refuses a project with no checks", () => {
    expect(() => resolveFixChecks(dir)).toThrow(FixAllGuardError);
  });
});

describe("runFixChecks", () => {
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
    const script = `const {spawn}=require('child_process');const c=spawn(process.execPath,['-e','setTimeout(()=>{},60000)'],{stdio:'ignore'});require('fs').writeFileSync(${JSON.stringify(pidFile)},String(c.pid));setTimeout(()=>{},60000)`;
    const started = Date.now();
    const r = await runFixChecks(dir, [node(script)], { timeoutMs: 1_000 });
    expect(Date.now() - started).toBeLessThan(10_000);
    expect(r).toMatchObject({ ok: false, timedOut: true });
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
