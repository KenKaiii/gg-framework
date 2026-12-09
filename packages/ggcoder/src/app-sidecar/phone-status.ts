// A session's run state as a phone shows it: working, needs you, done or failed,
// with the latest Proof when the run has ended.
import type { PhoneRunStatus, ProofSummary } from "@kenkaiiii/gg-protocol";
import type { RunOutcome } from "@kenkaiiii/gg-engine/internal/core/session-manager.js";

export interface PhoneSessionFacts {
  id: string;
  cwd: string;
  sessionPath: string | null;
  title: string;
  busy: boolean;
  awaitsUser: boolean;
  outcome: RunOutcome | null;
}

export function phoneRunStatus(
  s: PhoneSessionFacts,
  proof: ProofSummary | undefined,
  now = new Date(),
): PhoneRunStatus & { id: string } {
  const state: PhoneRunStatus["state"] = s.awaitsUser
    ? "needs_you"
    : s.busy
      ? "working"
      : s.outcome === "failed"
        ? "failed"
        : "done";
  const ended = state === "done" || state === "failed";
  return {
    id: s.id,
    sessionPath: s.sessionPath,
    cwd: s.cwd,
    title: s.title.trim().slice(0, 120) || "New session",
    state,
    updatedAt: now.toISOString(),
    // Only a Proof from this session's own run belongs on its Live Activity.
    ...(ended && proof && (!proof.sessionPath || proof.sessionPath === s.sessionPath)
      ? { proof }
      : {}),
  };
}
