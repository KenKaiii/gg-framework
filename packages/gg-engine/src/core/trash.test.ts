import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { discard, emptyTrash, moveToTrash, pathUsage } from "./trash.js";

const dirs: string[] = [];
async function tmp(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "gg-trash-"));
  dirs.push(dir);
  return dir;
}

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(dirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

const NOW = Date.parse("2026-12-03T12:00:00.000Z");

describe("moveToTrash", () => {
  it("moves a file under today's folder, keeping its path under the root", async () => {
    const base = await tmp();
    const root = path.join(base, "sessions");
    const trashDir = path.join(base, "trash");
    await fs.mkdir(path.join(root, "proj"), { recursive: true });
    await fs.writeFile(path.join(root, "proj", "a.jsonl"), "x");

    expect(
      await moveToTrash(path.join(root, "proj", "a.jsonl"), { trashDir, root, now: NOW }),
    ).toBe("moved");
    expect(await fs.readFile(path.join(trashDir, "2026-12-03", "proj", "a.jsonl"), "utf8")).toBe(
      "x",
    );
    await expect(fs.stat(path.join(root, "proj", "a.jsonl"))).rejects.toThrow();
  });

  it("keeps both when the same path is trashed twice in a day", async () => {
    const base = await tmp();
    const trashDir = path.join(base, "trash");
    for (const text of ["one", "two"]) {
      await fs.writeFile(path.join(base, "a.txt"), text);
      await moveToTrash(path.join(base, "a.txt"), { trashDir, root: base, now: NOW });
    }
    const day = path.join(trashDir, "2026-12-03");
    expect((await fs.readdir(day)).sort()).toEqual(["a.txt", "a.txt~2"]);
  });

  it.each(["EXDEV", "EBUSY"])("leaves the file for the next pass on %s", async (code) => {
    const base = await tmp();
    await fs.writeFile(path.join(base, "held.txt"), "x");
    vi.spyOn(fs, "rename").mockRejectedValueOnce(Object.assign(new Error(code), { code }));
    expect(
      await moveToTrash(path.join(base, "held.txt"), {
        trashDir: path.join(base, "trash"),
        root: base,
      }),
    ).toBe("skipped");
    expect(await fs.readFile(path.join(base, "held.txt"), "utf8")).toBe("x");
  });

  it("refuses a path outside its root", async () => {
    const base = await tmp();
    await expect(
      moveToTrash(path.join(base, "..", "elsewhere"), {
        trashDir: path.join(base, "trash"),
        root: base,
      }),
    ).rejects.toThrow(/not under/);
  });
});

describe("discard", () => {
  it("deletes outright without a trash folder, and reports what it freed", async () => {
    const base = await tmp();
    await fs.mkdir(path.join(base, "d"));
    await fs.writeFile(path.join(base, "d", "a"), "abc");
    await fs.writeFile(path.join(base, "d", "b"), "de");
    expect(await pathUsage(path.join(base, "d"))).toEqual({ files: 2, bytes: 5 });
    expect(await discard(path.join(base, "d"), { root: base })).toEqual({ files: 2, bytes: 5 });
    await expect(fs.stat(path.join(base, "d"))).rejects.toThrow();
  });

  it("reports nothing freed when the move is skipped", async () => {
    const base = await tmp();
    await fs.writeFile(path.join(base, "a"), "abc");
    vi.spyOn(fs, "rename").mockRejectedValueOnce(
      Object.assign(new Error("busy"), { code: "EBUSY" }),
    );
    expect(
      await discard(path.join(base, "a"), { root: base, trashDir: path.join(base, "trash") }),
    ).toEqual({ files: 0, bytes: 0 });
  });
});

describe("emptyTrash", () => {
  it("deletes day folders past a full 7 days, keeping recent ones and anything else", async () => {
    const trashDir = await tmp();
    for (const name of ["2026-11-20", "2026-11-25", "2026-11-26", "2026-12-03", "notes"]) {
      await fs.mkdir(path.join(trashDir, name, "x"), { recursive: true });
    }
    expect(await emptyTrash(trashDir, 7, NOW)).toBe(2);
    expect((await fs.readdir(trashDir)).sort()).toEqual(["2026-11-26", "2026-12-03", "notes"]);
  });

  it("is a no-op when there is no trash yet", async () => {
    expect(await emptyTrash(path.join(await tmp(), "missing"))).toBe(0);
  });
});
