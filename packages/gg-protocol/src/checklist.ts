export type ChecklistGroup =
  | "Foundations"
  | "Source control"
  | "Code quality"
  | "Design & UX"
  | "Safety"
  | "Performance"
  | "Shipping"
  | "Handover";

export type ChecklistResult = "pass" | "issues" | "not-applicable";

export type ChecklistStatus = "not-run" | "not-applicable" | "due" | "passed" | "needs-work";

/** Read-only setup observations, not an audit result. */
export interface ChecklistDetection {
  readonly summary: string;
  readonly facts: readonly string[];
}

/** One checklist item joined with its recorded result and current status. */
export interface ChecklistRow {
  readonly id: string;
  readonly group: ChecklistGroup;
  readonly title: string;
  readonly description: string;
  readonly check: string;
  readonly skill: string | null;
  readonly setupCommand: string | null;
  readonly status: ChecklistStatus;
  readonly checkedAt: string | null;
  readonly commit: string | null;
  readonly uncommittedChanges: boolean;
  readonly result: ChecklistResult | null;
  readonly summary: string | null;
  readonly findings: readonly string[];
  /** Findings the owner chose to leave as is; they don't block a pass. */
  readonly accepted: readonly string[];
  readonly evidence: readonly string[];
}

export interface ChecklistSnapshotRow extends ChecklistRow {
  readonly detection: ChecklistDetection | null;
  /** The instructions Check sends to the agent (built by the sidecar from the item). */
  readonly runPrompt: string | null;
  /** The project's commit or working tree changed after this result was recorded. */
  readonly changedSinceCheck: boolean;
}

export interface ChecklistSnapshot {
  readonly staleAfterDays: number;
  readonly detectionWarnings: readonly string[];
  readonly items: readonly ChecklistSnapshotRow[];
  /** The user left project knowledge out of prompts for this project (per user, not committed). */
  readonly knowledgeOff: boolean;
}
