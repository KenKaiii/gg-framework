import os from "node:os";
import path from "node:path";
import fs from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createProof,
  readProof,
  updateProof,
} from "@kenkaiiii/gg-engine/internal/core/proof-store.js";
import { createProofPr } from "./proof-pr.js";

describe("createProofPr", () => {
  let cwd: string;
  let publish = false;
  beforeEach(async () => {
    cwd = await fs.mkdtemp(path.join(os.tmpdir(), "gg-proof-pr-"));
    publish = false;
  });
  afterEach(async () => {
    await fs.rm(cwd, { recursive: true, force: true });
  });
  const deps = (git: (args: readonly string[]) => Promise<string>) => ({
    loadPublish: async () => publish,
    savePublish: async (_c: string, on: boolean) => void (publish = on),
    slug: async () => "acme/app",
    git: () => git,
  });

  it("adds nothing until the project opts in, then the latest verdict with its media", async () => {
    const shot = path.join(cwd, "shot.png");
    await fs.writeFile(shot, "png");
    const p = await createProof(cwd, { title: "Login", target: "web", plan: ["Sign in"] });
    await updateProof(cwd, p.id, {
      stage: "pass",
      steps: [{ title: "Sign in", status: "pass", evidence: [shot] }],
    });
    const calls: string[] = [];
    const fakeGit = async (args: readonly string[]) => {
      calls.push(args[0]!);
      if (args[0] === "hash-object") return "a".repeat(40);
      if (args[0] === "mktree") return "b".repeat(40);
      if (args[0] === "commit-tree") return "c".repeat(40);
      return "";
    };
    const pr = createProofPr(() => cwd, deps(fakeGit));
    expect(await pr.section(cwd)).toBeNull();
    await pr.setPublish(true);
    expect((await pr.status()).latest?.id).toBe(p.id);
    const md = (await pr.section(cwd))!;
    expect(md).toContain("**✅ Passed**: Login (1/1 steps)");
    expect(md).toContain(
      `https://github.com/acme/app/blob/${"c".repeat(40)}/${p.id}/shot.png?raw=true`,
    );
    expect(calls).toEqual(["ls-remote", "hash-object", "mktree", "mktree", "commit-tree", "push"]);
    expect((await readProof(cwd, p.id))?.published?.commit).toBe("c".repeat(40));
  });

  it("still writes the section when pushing the media fails", async () => {
    const p = await createProof(cwd, { title: "Cart", target: "web", plan: ["Pay"] });
    await fs.writeFile(path.join(cwd, "s.png"), "x");
    await updateProof(cwd, p.id, {
      stage: "fail",
      steps: [{ title: "Pay", status: "fail" }],
      evidence: [path.join(cwd, "s.png")],
    });
    publish = true;
    const pr = createProofPr(
      () => cwd,
      deps(async (args) => {
        if (args[0] === "push") throw new Error("remote: Permission denied");
        return "d".repeat(40);
      }),
    );
    const md = (await pr.section(cwd))!;
    expect(md).toContain("**❌ Failed**");
    expect(md).toContain("Screenshots couldn't be published (remote: Permission denied).");
  });
});
