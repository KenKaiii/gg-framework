import type { ProofStage } from "./proof.js";

export interface WorkspaceRunStart {
  conversationId: string;
  prompt: string;
  models: [string, string];
  confirmExtraUsage: true;
}

export type WorkspaceRunRequest =
  | ({ action: "start" } & WorkspaceRunStart)
  | { action: "status"; conversationId: string; runId?: string }
  | { action: "cancel"; conversationId: string; runId: string }
  | { action: "keep"; conversationId: string; runId: string; side: 0 | 1 };

export type WorkspaceEvidence =
  | { kind: "image" | "video"; path: string }
  | { kind: "proof"; path: string; id: string; stage: ProofStage };

export interface WorkspaceRunSide {
  model: string;
  branch: string;
  cwd: string | null;
  sessionPath: string | null;
  status: "starting" | "running" | "checking" | "completed" | "failed" | "cancelled" | "stale";
  error: string | null;
  checks: {
    command: string;
    status: "pending" | "running" | "passed" | "failed" | "cancelled";
    failure?: string;
  }[];
  checkError: string | null;
  // Relative to the pinned commit, including new files. Null means not measured.
  patch: { files: number; additions: number; deletions: number; binary: number } | null;
  // Provider-reported main agent turns, not a context estimate or a price.
  usage: {
    inputTokens: number;
    outputTokens: number;
    cacheRead: number;
    cacheWrite: number;
  } | null;
  evidence: WorkspaceEvidence[];
}

export interface WorkspaceRun {
  runId: string;
  conversationId: string;
  head: string;
  status:
    | "starting"
    | "running"
    | "cancelling"
    | "completed"
    | "partial"
    | "failed"
    | "cancelled"
    | "stale";
  sides: [WorkspaceRunSide, WorkspaceRunSide];
}

export type WorkspaceRunResponse =
  { state: "run"; run: WorkspaceRun } | { state: "idle" | "unsupported" | "stale"; reason: string };
