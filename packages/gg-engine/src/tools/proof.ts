import { z } from "zod";
import type { AgentTool, StructuredToolResult } from "@kenkaiiii/gg-agent";
import type { Proof } from "@kenkaiiii/gg-protocol";
import path from "node:path";
import {
  createProof,
  proofDir,
  readProof,
  shouldNudgeTestSkill,
  TEST_SKILL_PATH,
  updateProof,
} from "../core/proof-store.js";

const StepParams = z.object({
  title: z.string().min(1),
  status: z.enum(["pass", "fail", "skipped", "pending"]),
  detail: z.string().optional().describe("What you saw; for a failure, what went wrong"),
  evidence: z
    .array(z.string())
    .optional()
    .describe("Screenshot or video paths that show this step"),
});

const ProofParams = z.object({
  stage: z
    .enum(["plan", "running", "pass", "fail", "partial"])
    .describe("plan first (before testing), then the verdict"),
  title: z.string().optional().describe("What is being proved, e.g. 'Sign-up works on mobile'"),
  target: z.enum(["web", "phone", "desktop", "cli"]).optional(),
  plan: z.array(z.string()).max(12).optional().describe("plan stage: the checks you will run"),
  steps: z.array(StepParams).max(20).optional().describe("Each check and its result"),
  summary: z.string().optional().describe("One or two sentences on the outcome"),
  evidence: z
    .array(z.string())
    .max(12)
    .optional()
    .describe("Screenshot or video paths from browser/device"),
  id: z.string().optional().describe("Proof to update; defaults to the one this session started"),
});

const DESCRIPTION =
  "Create a Proof of user-visible behaviour only when explicitly requested or when an environment note " +
  "says the message came from the user's phone. A screenshot request alone needs no Proof. " +
  'Call stage "plan" before testing, then report the verdict with each step and its evidence paths. ' +
  "Prefer screenshots. Record video only if requested or a phone Proof needs to show motion. " +
  "Pass only when every step passed with evidence; otherwise report fail or partial.";

const VERDICT_LABEL = { pass: "PASS", fail: "FAIL", partial: "PARTIAL" } as const;

// First line names proof.json so a resumed session can show the card (extractProofFile).
const result = (proof: Proof, text: string): StructuredToolResult => ({
  content: [
    { type: "text", text: `Proof → ${path.join(proofDir(proof.cwd, proof.id), "proof.json")}` },
    { type: "text", text },
  ],
  details: { proof },
});

export interface ProofToolOptions {
  getSessionPath?: () => string | undefined;
}

export function createProofTool(
  cwd: string,
  opts: ProofToolOptions = {},
): AgentTool<typeof ProofParams> {
  let current: string | undefined;
  return {
    name: "proof",
    description: DESCRIPTION,
    parameters: ProofParams,
    executionMode: "sequential",
    async execute(args): Promise<string | StructuredToolResult> {
      let proof: Proof;
      if (args.stage === "plan") {
        const plan = (args.plan ?? []).map((s) => s.trim()).filter(Boolean);
        if (!args.title?.trim() || !plan.length)
          return 'The plan stage needs a title and plan: ["check 1", "check 2", …].';
        proof = await createProof(cwd, {
          title: args.title.trim(),
          target: args.target ?? "web",
          plan,
          sessionPath: opts.getSessionPath?.(),
        });
        current = proof.id;
        return result(
          proof,
          `Proof ${proof.id} planned (${plan.length} checks). Run the checks, then call proof with the verdict, steps and evidence.`,
        );
      }

      const id = args.id ?? current;
      const existing = id ? await readProof(cwd, id) : undefined;
      if (!existing) return 'No Proof to update. Start with proof({stage: "plan", title, plan}).';
      if (args.stage === "pass") {
        const steps = args.steps ?? existing.steps;
        const notPassed = steps.filter((s) => s.status !== "pass");
        if (!steps.length || notPassed.length)
          return `Not a pass: ${notPassed.map((s) => `"${s.title}" is ${s.status}`).join(", ") || "no steps"}. Use "fail" or "partial", or finish the steps.`;
        const evidenceCount =
          (args.evidence?.length ?? 0) +
          steps.reduce(
            (n, s) => n + ("evidence" in s && Array.isArray(s.evidence) ? s.evidence.length : 0),
            0,
          ) +
          existing.evidence.length;
        if ((args.target ?? existing.target) !== "cli" && evidenceCount === 0)
          return "A pass needs evidence: attach the screenshot or video paths that show it working.";
      }
      try {
        proof = await updateProof(cwd, existing.id, {
          stage: args.stage,
          steps: args.steps,
          summary: args.summary,
          evidence: args.evidence,
        });
      } catch (err) {
        return `Proof not updated: ${err instanceof Error ? err.message : String(err)}`;
      }
      current = proof.id;
      if (args.stage === "running") return result(proof, `Proof ${proof.id} running.`);

      const passed = proof.steps.filter((s) => s.status === "pass").length;
      let text =
        `Proof ${proof.id}: ${VERDICT_LABEL[args.stage]} (${passed}/${proof.steps.length} steps, ` +
        `${proof.evidence.length} media) → ${proof.reportPath}`;
      if (args.stage === "pass" && (await shouldNudgeTestSkill(cwd, proof.id)))
        text +=
          `\n\nFirst passing Proof here and no ${TEST_SKILL_PATH}. Ask the user with ask_user whether to save ` +
          "how you started, signed in to and tested this app as that skill, so the next run starts fast.";
      return result(proof, text);
    },
  };
}
