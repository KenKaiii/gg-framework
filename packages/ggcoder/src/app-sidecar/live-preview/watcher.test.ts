import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { distinctRoots, isWatchedPath, watchProject, type ProjectWatcher } from "./watcher.js";

let dir: string;
let watcher: ProjectWatcher | null = null;

beforeEach(async () => {
  dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "gg-watch-")));
  await fs.mkdir(path.join(dir, "src"), { recursive: true });
  await fs.mkdir(path.join(dir, "node_modules", "dep"), { recursive: true });
  await fs.writeFile(path.join(dir, "src", "a.ts"), "a");
  await fs.writeFile(path.join(dir, "src", "gone.css"), "b");
  // Let creation events drain before the watcher starts (FSEvents batches them).
  await new Promise((r) => setTimeout(r, 150));
});

afterEach(async () => {
  watcher?.close();
  watcher = null;
  await fs.rm(dir, { recursive: true, force: true });
});

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function collect(roots: string[], settleMs = 120) {
  const batches: string[][] = [];
  watcher = watchProject(roots, (files) => batches.push(files), { settleMs });
  return batches;
}

async function until(check: () => boolean, ms = 3000) {
  const end = Date.now() + ms;
  while (!check() && Date.now() < end) await wait(25);
}

/**
 * macOS can drop a change made just as the watcher starts. Save a file until
 * one lands, then forget those batches: the change under test comes after the
 * watcher is known to be listening, and can't be repeated the way a save can.
 */
async function listening(batches: string[][], settleMs = 120) {
  let saves = 0;
  await vi.waitFor(
    async () => {
      await fs.writeFile(path.join(dir, "src", "a.ts"), `warm ${saves++}`);
      expect(batches.length).toBeGreaterThan(0);
    },
    // Spaced past the settle window, so each save gets to land.
    { timeout: 10_000, interval: Math.max(400, settleMs + 300) },
  );
  await wait(settleMs + 300);
  batches.length = 0;
}

describe("isWatchedPath", () => {
  it("takes source and asset files, skips noise folders and file types", () => {
    expect(isWatchedPath("src/App.tsx")).toBe(true);
    expect(isWatchedPath("index.html")).toBe(true);
    expect(isWatchedPath("lib/main.dart")).toBe(true);
    expect(isWatchedPath("node_modules/x/index.js")).toBe(false);
    expect(isWatchedPath(".git/HEAD")).toBe(false);
    expect(isWatchedPath("src\\.next\\page.js")).toBe(false);
    expect(isWatchedPath("server.log")).toBe(false);
    expect(isWatchedPath("data/app.sqlite")).toBe(false);
    expect(isWatchedPath("db.sqlite-journal")).toBe(false);
    expect(isWatchedPath("src")).toBe(false);
  });
});

describe("distinctRoots", () => {
  it("drops roots already seen through another, keeps ones under a skipped folder", () => {
    const r = (p: string) => path.resolve(p);
    expect(distinctRoots(["/p", "/p/public", "/other"])).toEqual([r("/p"), r("/other")]);
    expect(distinctRoots(["/p", "/p/build"])).toEqual([r("/p"), r("/p/build")]);
  });
});

describe("watchProject", () => {
  it("reports a multi-file edit once it settles, as one batch", { timeout: 20_000 }, async () => {
    // Wide enough that a loaded CI machine still delivers both writes within it.
    const batches = collect([dir], 600);
    // An unwarmed watcher can drop the first write, splitting or losing the batch.
    await listening(batches, 600);
    await fs.writeFile(path.join(dir, "src", "a.ts"), "changed");
    await fs.writeFile(path.join(dir, "src", "b.html"), "<p>new</p>");
    await until(() => batches.length > 0);
    await wait(800);
    expect(batches).toHaveLength(1);
    expect(batches[0]).toEqual(
      expect.arrayContaining([path.join(dir, "src", "a.ts"), path.join(dir, "src", "b.html")]),
    );
  });

  it("reports deletes", async () => {
    const batches = collect([dir]);
    await listening(batches);
    await fs.rm(path.join(dir, "src", "gone.css"));
    await until(() => batches.flat().some((f) => f.endsWith("gone.css")));
    expect(batches.flat()).toContain(path.join(dir, "src", "gone.css"));
    // Room for the warm-up's retries on a loaded machine.
  }, 20_000);

  it("ignores skipped folders and non-source files", async () => {
    const batches = collect([dir]);
    await fs.writeFile(path.join(dir, "node_modules", "dep", "index.js"), "x");
    await fs.writeFile(path.join(dir, "dev.log"), "line");
    await fs.writeFile(path.join(dir, "app.sqlite"), "x");
    await wait(600);
    expect(batches).toEqual([]);
  });

  it("stops reporting once closed", async () => {
    const batches = collect([dir]);
    watcher!.close();
    await fs.writeFile(path.join(dir, "src", "a.ts"), "after close");
    await wait(400);
    expect(batches).toEqual([]);
  });
});

describe("watchProject folder by folder (Linux)", () => {
  it("sees new folders' files and skips ignored folders", async () => {
    const batches: string[][] = [];
    watcher = watchProject([dir], (files) => batches.push(files), {
      settleMs: 120,
      byFolder: true,
    });
    await listening(batches);
    await fs.writeFile(path.join(dir, "node_modules", "dep", "index.js"), "x");
    await fs.mkdir(path.join(dir, "src", "new"));
    await wait(100);
    await fs.writeFile(path.join(dir, "src", "new", "page.html"), "<p>hi</p>");
    await until(() => batches.flat().some((f) => f.endsWith("page.html")));
    expect(batches.flat()).toContain(path.join(dir, "src", "new", "page.html"));
    expect(batches.flat().some((f) => f.includes("node_modules"))).toBe(false);
  }, 20_000);

  it("reports files already in a new folder when its watch starts", async () => {
    const batches: string[][] = [];
    watcher = watchProject([dir], (files) => batches.push(files), {
      settleMs: 120,
      byFolder: true,
    });
    await listening(batches);
    // Written before the new folder's own watch can exist.
    await fs.mkdir(path.join(dir, "src", "fresh", "deep"), { recursive: true });
    await fs.writeFile(path.join(dir, "src", "fresh", "deep", "page.html"), "<p>hi</p>");
    await until(() => batches.flat().some((f) => f.endsWith("page.html")));
    expect(batches.flat()).toContain(path.join(dir, "src", "fresh", "deep", "page.html"));
  }, 20_000);
});
