import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { PlayCritter } from "@kenkaiiii/gg-protocol";
import { pickCritter, playSlug, withFolderAdded, withPlayLock } from "./play-store.js";

describe("play store", () => {
  let tmp: string;
  let root: string;
  let project: string;

  beforeEach(async () => {
    tmp = await fs.mkdtemp(path.join(os.tmpdir(), "gg-play-"));
    root = path.join(tmp, "play");
    project = path.join(tmp, "app");
    await fs.mkdir(project);
  });

  afterEach(async () => {
    await fs.rm(tmp, { recursive: true, force: true });
  });

  it("picks the first tint nobody has, and never a face already used", () => {
    const first = pickCritter("Capitano", []);
    expect(first.tint).toBe("sky");
    const second = pickCritter("Kapitan", [first]);
    expect(second.tint).toBe("butter");
    const used: PlayCritter[] = [];
    for (let i = 0; i < 30; i++) used.push(pickCritter("Capitano", used));
    expect(new Set(used.map((c) => JSON.stringify(c))).size).toBe(30);
  });

  it("makes file-safe ids", () => {
    expect(playSlug("Web-App")).toBe("web-app");
    expect(playSlug("!!")).toBe("channel");
  });

  it("runs changes to one file one at a time", async () => {
    const order: number[] = [];
    await Promise.all([
      withPlayLock("f", async () => {
        await new Promise((r) => setTimeout(r, 10));
        order.push(1);
      }),
      withPlayLock("f", async () => {
        order.push(2);
      }),
    ]);
    expect(order).toEqual([1, 2]);
  });

  it("adds folders like openbot: existing, not covered, not Play's own", async () => {
    const site = path.join(tmp, "site");
    const docs = path.join(site, "docs");
    await fs.mkdir(docs, { recursive: true });
    expect(await withFolderAdded([docs], site, 20, root)).toEqual({ ok: true, value: [site] });
    expect(await withFolderAdded([site], docs, 20, root)).toMatchObject({
      ok: false,
      error: expect.stringContaining("which is already added"),
    });
    expect(await withFolderAdded([site], site, 20, root)).toMatchObject({ ok: false });
    expect(await withFolderAdded([], root, 20, root)).toMatchObject({ ok: false });
    expect(await withFolderAdded([], path.join(tmp, "nope"), 20, root)).toMatchObject({
      ok: false,
    });
    expect(await withFolderAdded([site], project, 1, root)).toMatchObject({ ok: false });
  });
});
