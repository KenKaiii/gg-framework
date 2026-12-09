import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import { pruneUploads } from "./upload-prune.js";

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

const DAY = 86_400_000;
const exists = (p: string): Promise<boolean> =>
  fs.stat(p).then(
    () => true,
    () => false,
  );

async function setup() {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "gg-uploads-"));
  dirs.push(base);
  const cwd = path.join(base, "proj");
  const uploads = path.join(cwd, ".gg", "uploads");
  const sessions = path.join(base, "sessions", "proj");
  await fs.mkdir(uploads, { recursive: true });
  await fs.mkdir(sessions, { recursive: true });
  const upload = async (name: string, ageDays: number): Promise<string> => {
    const file = path.join(uploads, name);
    await fs.writeFile(file, "x");
    const when = new Date(Date.now() - ageDays * DAY);
    await fs.utimes(file, when, when);
    return file;
  };
  return { base, cwd, sessions, upload, trashDir: path.join(base, "trash") };
}

describe("pruneUploads", () => {
  it("trashes old uploads no recent conversation names, keeping the rest", async () => {
    const { cwd, sessions, upload, trashDir } = await setup();
    const unused = await upload("m1-old.png", 40);
    const named = await upload("m2-cited.png", 40);
    const zipped = await upload("m3-zipped.pdf", 40);
    const recent = await upload("m4-new.png", 3);
    await fs.writeFile(path.join(sessions, "a.jsonl"), `{"text":"see ${path.basename(named)}"}\n`);
    await fs.writeFile(
      path.join(sessions, "b.jsonl.gz"),
      zlib.gzipSync(`{"text":"${path.basename(zipped)}"}\n`),
    );

    const result = await pruneUploads({ cwd, sessionDirs: [sessions], trashDir });

    expect(result.trashed).toBe(1);
    expect(await exists(unused)).toBe(false);
    expect(await exists(named)).toBe(true);
    expect(await exists(zipped)).toBe(true);
    expect(await exists(recent)).toBe(true);
    const [day] = await fs.readdir(trashDir);
    const rel = path.relative(path.parse(unused).root, unused);
    expect(await exists(path.join(trashDir, day!, rel))).toBe(true);
  });

  it("ignores old conversations, except the one just opened", async () => {
    const { cwd, sessions, upload, trashDir } = await setup();
    const a = await upload("m1-a.png", 40);
    const b = await upload("m2-b.png", 40);
    const oldSession = path.join(sessions, "old.jsonl");
    const opened = path.join(sessions, "opened.jsonl");
    await fs.writeFile(oldSession, "m1-a.png");
    await fs.writeFile(opened, "m2-b.png");
    const past = new Date(Date.now() - 60 * DAY);
    await fs.utimes(oldSession, past, past);
    await fs.utimes(opened, past, past);

    await pruneUploads({ cwd, sessionDirs: [sessions], alsoScan: [opened], trashDir });

    expect(await exists(a)).toBe(false);
    expect(await exists(b)).toBe(true);
  });

  it("reads the conversation just opened through its archive redirect", async () => {
    // An opened archived conversation now stays archived: its .jsonl is only a
    // redirect, so reading it raw would leave its uploads unprotected.
    const { cwd, sessions, upload, trashDir } = await setup();
    const cited = await upload("m5-cited.png", 40);
    const opened = path.join(sessions, "opened.jsonl");
    await fs.writeFile(`${opened}.gz`, zlib.gzipSync(`{"text":"${path.basename(cited)}"}\n`));
    await fs.writeFile(
      opened,
      `${JSON.stringify({ type: "gg_session_redirect", version: 1, target: "opened.jsonl.gz" })}\n`,
    );
    const past = new Date(Date.now() - 60 * DAY);
    await fs.utimes(opened, past, past);
    await fs.utimes(`${opened}.gz`, past, past);

    await pruneUploads({ cwd, sessionDirs: [sessions], alsoScan: [opened], trashDir });

    expect(await exists(cited)).toBe(true);
  });

  it("does nothing when the project has no uploads folder", async () => {
    const { base, trashDir } = await setup();
    expect(await pruneUploads({ cwd: path.join(base, "none"), sessionDirs: [], trashDir })).toEqual(
      { trashed: 0 },
    );
  });
});
