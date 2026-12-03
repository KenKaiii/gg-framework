import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { FeatureMapSnapshot } from "@kenkaiiii/gg-protocol";
import { createFeatureMapWatch, isWriteTool, writePaths } from "./feature-map-watch.js";

let root: string;
let stateDir: string;
beforeEach(async () => {
  root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "gg-fm-watch-")));
  stateDir = await fs.mkdtemp(path.join(os.tmpdir(), "gg-fm-state-"));
  git("init", "-q");
});
afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
  await fs.rm(stateDir, { recursive: true, force: true });
});

function git(...args: string[]): void {
  execFileSync("git", ["-c", "user.email=t@example.com", "-c", "user.name=t", ...args], {
    cwd: root,
  });
}
async function put(rel: string, content: string): Promise<void> {
  await fs.mkdir(path.dirname(path.join(root, rel)), { recursive: true });
  await fs.writeFile(path.join(root, rel), content);
}
const MAP = JSON.stringify({
  features: [{ id: "core", name: "Core", area: "Work", files: ["src/"] }],
});
const until = async (ok: () => boolean): Promise<void> => {
  for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 10));
  expect(ok()).toBe(true);
};
const kinds = (s: FeatureMapSnapshot | undefined): string[] =>
  s?.features.find((f) => f.id === "core")?.actions.map((a) => a.kind) ?? [];

describe("writePaths", () => {
  it("finds paths in write and edit arguments", () => {
    expect(isWriteTool("edit")).toBe(true);
    expect(isWriteTool("bash")).toBe(false);
    expect(writePaths({ file_path: "a.ts", edits: [{ path: "b.ts" }] }).sort()).toEqual([
      "a.ts",
      "b.ts",
    ]);
  });
});

describe("createFeatureMapWatch", () => {
  it("is none before a map exists and fills in once the agent writes one", async () => {
    const watch = createFeatureMapWatch({ stateDir, debounceMs: 5 });
    const seen: FeatureMapSnapshot[] = [];
    const handle = watch.acquire(root, (s) => seen.push(s));
    expect((await handle.snapshot()).state).toBe("none");

    await put("src/a.ts", "export const a = 1;\n// TODO\n");
    await put(".gg-feature-map.json", MAP);
    handle.noteToolStart("t1", "write", { file_path: path.join(root, ".gg-feature-map.json") });
    handle.noteToolEnd("t1", false);
    await until(() => seen.at(-1)?.state === "ready");
    expect(kinds(seen.at(-1))).toContain("todo");
    handle.release();
    expect(watch.size()).toBe(0);
  });

  it("is shared per project, re-checks edits debounced, and broadcasts only changes", async () => {
    await put("src/a.ts", "export const a = 1;\n");
    await put(".gg-feature-map.json", MAP);
    git("add", ".");
    git("commit", "-qm", "init");
    const watch = createFeatureMapWatch({ stateDir, debounceMs: 5 });
    const one: FeatureMapSnapshot[] = [];
    const two: FeatureMapSnapshot[] = [];
    const h1 = watch.acquire(root, (s) => one.push(s));
    const h2 = watch.acquire(path.join(root, "."), (s) => two.push(s));
    expect(watch.size()).toBe(1);
    await h1.snapshot();
    expect(one).toHaveLength(1);
    expect(two).toHaveLength(1);

    // An edit that changes nothing the map shows: no broadcast.
    await put("src/a.ts", "export const a = 2;\n");
    h1.noteToolStart("e1", "edit", { file_path: "src/a.ts" });
    h1.noteToolEnd("e1", false);
    await new Promise((r) => setTimeout(r, 60));
    expect(one).toHaveLength(1);

    // A bash command that adds a TODO: the sweep finds it.
    await put("src/a.ts", "export const a = 2;\n// FIXME\n");
    h2.noteToolStart("b1", "bash", { command: "echo" });
    h2.noteToolEnd("b1", false);
    await until(() => kinds(one.at(-1)).includes("todo"));
    expect(two.at(-1)).toEqual(one.at(-1));

    // A failed write queues nothing.
    h1.noteToolStart("e2", "edit", { file_path: "src/a.ts" });
    h1.noteToolEnd("e2", true);
    h1.release();
    expect(watch.size()).toBe(1);
    h2.release();
    expect(watch.size()).toBe(0);
  });

  it("keeps a released project's map a while, so a switch back skips the full check", async () => {
    // Switching sessions released and re-acquired the map; each return re-ran
    // the full check (it parses the whole project) on top of the session's load.
    await put("src/a.ts", "export const a = 1;\n");
    await put(".gg-feature-map.json", MAP);
    git("add", ".");
    git("commit", "-qm", "init");
    const watch = createFeatureMapWatch({ stateDir, debounceMs: 5, keepMs: 60_000 });
    const first = watch.acquire(root, () => {});
    const before = await first.snapshot();
    first.release();
    expect(watch.size()).toBe(0);

    // Changed while nobody watched: the return answers at once, then catches up.
    await put("src/a.ts", "export const a = 1;\n// FIXME\n");
    const seen: FeatureMapSnapshot[] = [];
    const again = watch.acquire(root, (s) => seen.push(s));
    expect(await again.snapshot()).toBe(before);
    await until(() => kinds(seen.at(-1)).includes("todo"));
    again.release();
  });

  it("drops a released project's map once the keep time is up", async () => {
    await put(".gg-feature-map.json", MAP);
    const watch = createFeatureMapWatch({ stateDir, debounceMs: 5, keepMs: 20 });
    const handle = watch.acquire(root, () => {});
    const before = await handle.snapshot();
    handle.release();
    await new Promise((r) => setTimeout(r, 60));
    const fresh = watch.acquire(root, () => {});
    expect(await fresh.snapshot()).not.toBe(before);
    fresh.release();
  });

  it("refresh re-checks at once, queued behind a check in flight, and returns the new map", async () => {
    await put("src/a.ts", "export const a = 1;\n");
    await put(".gg-feature-map.json", MAP);
    git("add", ".");
    git("commit", "-qm", "init");
    // A long debounce: only refresh() can re-check within this test.
    const watch = createFeatureMapWatch({ stateDir, debounceMs: 60_000 });
    const seen: FeatureMapSnapshot[] = [];
    const handle = watch.acquire(root, (s) => seen.push(s));
    const order: string[] = [];
    const first = handle.snapshot().then((s) => (order.push("first"), s));
    // Queued behind the first check, which is still in flight.
    const refreshed = handle.refresh().then((s) => (order.push("refresh"), s));
    await first;
    await refreshed;
    expect(order).toEqual(["first", "refresh"]);
    await put("src/a.ts", "export const a = 1;\n// TODO\n");
    const snap = await handle.refresh();
    expect(kinds(snap)).toContain("todo");
    expect(seen.at(-1)).toEqual(snap);

    // An edit noted on the debounce is covered by refresh, at once.
    await put("src/a.ts", "export const a = 1;\n");
    handle.noteToolStart("e1", "edit", { file_path: "src/a.ts" });
    handle.noteToolEnd("e1", false);
    expect(kinds(await handle.refresh())).not.toContain("todo");
    handle.release();
  });

  it("clears a history finding once the action ran and its files changed, and remembers it", async () => {
    await put(".gg-feature-map.json", MAP);
    await put("src/a.ts", "export const a = 0;\n");
    git("add", ".");
    git("commit", "-qm", "init");
    for (let i = 1; i <= 6; i++) {
      await put("src/a.ts", `export const a = ${i};\n`);
      git("commit", "-qam", `fix: bug ${i}`);
    }
    const watch = createFeatureMapWatch({ stateDir, debounceMs: 5 });
    const seen: FeatureMapSnapshot[] = [];
    const handle = watch.acquire(root, (s) => seen.push(s));
    const first = await handle.snapshot();
    const fragile = first.features[0]?.actions.find((a) => a.kind === "fragile");
    expect(fragile?.id).toBe("fragile:src/a.ts");
    expect(await handle.act("core", fragile?.id ?? "")).toBe(true);
    expect(await handle.act("core", "nope")).toBe(false);

    // The fix lands a moment later.
    await new Promise((r) => setTimeout(r, 20));
    await put("src/a.ts", "export const a = 7;\n");
    handle.noteToolStart("e1", "edit", { file_path: "src/a.ts" });
    handle.noteToolEnd("e1", false);
    await until(() => !kinds(seen.at(-1)).includes("fragile"));
    handle.release();

    // A fresh watch reads the saved state.
    const again = createFeatureMapWatch({ stateDir, debounceMs: 5 }).acquire(root, () => {});
    expect(kinds(await again.snapshot())).not.toContain("fragile");
    again.release();
  });
});
