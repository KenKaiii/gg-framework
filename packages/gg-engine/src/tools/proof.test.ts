import os from "node:os";
import path from "node:path";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { StructuredToolResult, ToolContext } from "@kenkaiiii/gg-agent";
import type { Proof } from "@kenkaiiii/gg-protocol";
import { createProofTool } from "./proof.js";
import { listProofs, readProof, TEST_SKILL_PATH } from "../core/proof-store.js";

const ctx: ToolContext = { signal: new AbortController().signal, toolCallId: "t" };
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const textOf = (r: string | StructuredToolResult): string =>
  typeof r === "string"
    ? r
    : (r.content as { text?: string }[]).map((c) => c.text ?? "").join("\n");
const proofOf = (r: string | StructuredToolResult): Proof =>
  ((r as StructuredToolResult).details as { proof: Proof }).proof;

describe("proof tool", () => {
  let cwd: string;
  beforeEach(async () => {
    cwd = await mkdtemp(path.join(os.tmpdir(), "gg-proof-"));
    await mkdir(path.join(cwd, ".gg", "browser"), { recursive: true });
    await writeFile(path.join(cwd, ".gg", "browser", "shot-1.png"), PNG);
    await writeFile(path.join(cwd, ".gg", "browser", "video-1.mp4"), Buffer.from("mp4"));
    await writeFile(path.join(cwd, ".gg", "browser", "video-1.jpg"), Buffer.from("jpg"));
    await writeFile(path.join(cwd, ".gg", "browser", "video-1.vtt"), "WEBVTT\n");
  });
  afterEach(async () => {
    await rm(cwd, { recursive: true, force: true });
  });

  it("plans, then records a passing verdict with evidence copied in and a report", async () => {
    const tool = createProofTool(cwd, { getSessionPath: () => "/s.jsonl" });
    const planned = await tool.execute(
      { stage: "plan", title: "Login works", plan: ["Open login", "Sign in"] },
      ctx,
    );
    const p0 = proofOf(planned);
    expect(p0.stage).toBe("plan");
    expect(p0.steps.map((s) => s.status)).toEqual(["pending", "pending"]);
    expect(p0.sessionPath).toBe("/s.jsonl");

    const done = await tool.execute(
      {
        stage: "pass",
        summary: "Signed in and saw the dashboard.",
        steps: [
          { title: "Open login", status: "pass", evidence: [".gg/browser/shot-1.png"] },
          { title: "Sign in", status: "pass", evidence: [".gg/browser/video-1.mp4"] },
        ],
      },
      ctx,
    );
    const p = proofOf(done);
    expect(textOf(done)).toMatch(/: PASS \(2\/2 steps, 2 media\)/);
    expect(p.evidence).toHaveLength(2);
    const video = p.evidence[1]!;
    expect(video.kind).toBe("video");
    expect(video.poster && existsSync(video.poster)).toBe(true);
    expect(video.captions && existsSync(video.captions)).toBe(true);
    expect(video.path.startsWith(path.join(cwd, ".gg", "proof", p.id, "media"))).toBe(true);
    const html = await readFile(p.reportPath!, "utf8");
    expect(html).toContain("data:image/png;base64,");
    expect(html).toContain("<video");
    expect(html).toContain("Login works");
    expect((await readProof(cwd, p.id))?.stage).toBe("pass");
    expect((await listProofs(cwd))[0]).toMatchObject({ id: p.id, stepsPassed: 2, stepsTotal: 2 });
  });

  it("nudges for a test skill on the first pass only, and not once the skill exists", async () => {
    const run = async () => {
      const tool = createProofTool(cwd);
      await tool.execute({ stage: "plan", title: "Home", plan: ["Loads"] }, ctx);
      return textOf(
        await tool.execute(
          {
            stage: "pass",
            steps: [{ title: "Loads", status: "pass" }],
            evidence: [".gg/browser/shot-1.png"],
          },
          ctx,
        ),
      );
    };
    expect(await run()).toContain("ask_user");
    expect(await run()).not.toContain("ask_user");
    await rm(path.join(cwd, ".gg", "proof"), { recursive: true });
    await mkdir(path.dirname(path.join(cwd, TEST_SKILL_PATH)), { recursive: true });
    await writeFile(path.join(cwd, TEST_SKILL_PATH), "---\nname: test-this-app\n---\n");
    expect(await run()).not.toContain("ask_user");
  });

  it("refuses a pass with a failed step or no evidence, and accepts fail", async () => {
    const tool = createProofTool(cwd);
    expect(textOf(await tool.execute({ stage: "pass" }, ctx))).toMatch(/No Proof to update/);
    await tool.execute({ stage: "plan", title: "Cart", plan: ["Add", "Pay"] }, ctx);
    const steps = [
      { title: "Add", status: "pass" as const },
      { title: "Pay", status: "fail" as const, detail: "500 from /pay" },
    ];
    expect(textOf(await tool.execute({ stage: "pass", steps }, ctx))).toMatch(
      /Not a pass: "Pay" is fail/,
    );
    expect(
      textOf(
        await tool.execute(
          { stage: "pass", steps: [steps[0]!, { title: "Pay", status: "pass" as const }] },
          ctx,
        ),
      ),
    ).toMatch(/needs evidence/);
    const failed = await tool.execute({ stage: "fail", steps, summary: "Payment fails." }, ctx);
    expect(proofOf(failed).stage).toBe("fail");
    expect(textOf(failed)).toContain("FAIL (1/2 steps");
    expect(textOf(await tool.execute({ stage: "partial", evidence: ["notes.txt"] }, ctx))).toMatch(
      /not a screenshot or recording/,
    );
  });
});
