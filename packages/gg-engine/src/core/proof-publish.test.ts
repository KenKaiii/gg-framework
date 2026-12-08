import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Proof } from "@kenkaiiii/gg-protocol";
import { chooseMedia, proofPrSection, publishProofMedia, type ProofGit } from "./proof-publish.js";

const exec = promisify(execFile);

describe("publishProofMedia", { timeout: 30_000 }, () => {
  let root: string;
  let work: string;
  let remote: string;
  let git: ProofGit;
  const run = (cwd: string, args: string[]) => exec("git", args, { cwd }).then((r) => r.stdout);

  beforeAll(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), "gg-publish-"));
    remote = path.join(root, "remote.git");
    work = path.join(root, "work");
    await exec("git", ["init", "--bare", "-q", remote]);
    await exec("git", ["init", "-q", "-b", "main", work]);
    await run(work, [
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@t",
      "commit",
      "-q",
      "--allow-empty",
      "-m",
      "init",
    ]);
    await run(work, ["remote", "add", "origin", remote]);
    git = (args, opts) =>
      new Promise((resolve, reject) => {
        const child = execFile(
          "git",
          [...args],
          { cwd: work, env: { ...process.env, ...opts?.env } },
          (err, out) => (err ? reject(err) : resolve(out)),
        );
        if (opts?.input !== undefined) child.stdin!.end(opts.input);
      });
  });
  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  const proof = async (id: string, files: Record<string, string>): Promise<Proof> => {
    const evidence = [];
    for (const [name, body] of Object.entries(files)) {
      const p = path.join(root, `${id}-${name}`);
      await writeFile(p, body);
      evidence.push(
        name.endsWith(".mp4")
          ? { kind: "video" as const, path: p, mediaType: "video/mp4" }
          : { kind: "image" as const, path: p, mediaType: "image/png" },
      );
    }
    return {
      id,
      title: "Login",
      stage: "pass",
      target: "web",
      createdAt: "",
      updatedAt: "",
      cwd: work,
      plan: [],
      steps: [{ title: "Sign in", status: "pass" }],
      evidence,
    };
  };

  it("pushes media to an orphan branch without touching the checkout, and adds to it later", async () => {
    const before = await run(work, ["status", "--porcelain", "--branch"]);
    const first = await publishProofMedia(
      git,
      await proof("p1", { "a.png": "png-a", "clip.mp4": "mp4" }),
      { slug: "acme/app" },
    );
    expect(await run(work, ["status", "--porcelain", "--branch"])).toBe(before);
    expect(await run(work, ["rev-parse", "--abbrev-ref", "HEAD"])).toBe("main\n");
    expect(first.files.map((f) => f.path)).toEqual(["p1/p1-a.png", "p1/p1-clip.mp4"]);
    expect(first.files[0]!.url).toBe(
      `https://github.com/acme/app/blob/${first.commit}/p1/p1-a.png?raw=true`,
    );
    const second = await publishProofMedia(git, await proof("p2", { "b.png": "png-b" }), {
      slug: "acme/app",
    });
    const tree = await exec("git", ["ls-tree", "-r", "--name-only", "gg-proof"], {
      cwd: remote,
    }).then((r) => r.stdout);
    expect(tree.split("\n").filter(Boolean)).toEqual([
      "p1/p1-a.png",
      "p1/p1-clip.mp4",
      "p2/p2-b.png",
    ]);
    const parents = await exec("git", ["log", "--format=%P", "-1", "gg-proof"], {
      cwd: remote,
    }).then((r) => r.stdout.trim());
    expect(parents).toBe(first.commit);
    expect(second.commit).not.toBe(first.commit);
    expect(
      await exec("git", ["show", `gg-proof:p2/p2-b.png`], { cwd: remote }).then((r) => r.stdout),
    ).toBe("png-b");
  });

  it("keeps pictures first and skips what doesn't fit the cap", async () => {
    const p = await proof("p3", { "big.mp4": "x".repeat(50), "s.png": "y".repeat(10) });
    const { chosen, skipped } = await chooseMedia(p.evidence, 40);
    expect(chosen.map((c) => path.basename(c.media.path))).toEqual(["p3-s.png"]);
    expect(skipped.map((m) => path.basename(m.path))).toEqual(["p3-big.mp4"]);
  });

  it("writes a PR section with steps, inline pictures and a clip link", async () => {
    const p = await proof("p4", { "a.png": "a", "v.mp4": "v" });
    const published = await publishProofMedia(git, p, { slug: "acme/app" });
    const md = proofPrSection({ ...p, summary: "Signed in." }, published);
    expect(md).toContain("## Proof");
    expect(md).toContain("**✅ Passed**: Login (1/1 steps)");
    expect(md).toContain("- [x] Sign in");
    expect(md).toContain(
      `<img src="https://github.com/acme/app/blob/${published.commit}/p4/p4-a.png?raw=true"`,
    );
    expect(md).toContain(
      `🎬 [Recording](https://github.com/acme/app/blob/${published.commit}/p4/p4-v.mp4)`,
    );
    expect(proofPrSection(p, null, "Media wasn't published.")).toContain(
      "_Media wasn't published._",
    );
    expect(await readFile(path.join(root, "p4-a.png"), "utf8")).toBe("a");
  });
});
