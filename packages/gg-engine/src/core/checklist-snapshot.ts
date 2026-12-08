import { CHECKLIST_ITEMS, CHECKLIST_STALE_DAYS, getChecklistItem } from "./checklist-items.js";
import { detectChecklist } from "./checklist-detection.js";
import { changedSinceCheck, readGitState, type GitState } from "./checklist-git.js";
import { checklistRunPrompt } from "./checklist-prompt.js";
import { checklistView, readChecklist, type Result } from "./checklist-store.js";
import { isKnowledgeOff } from "./knowledge-switch.js";
import { log } from "@kenkaiiii/gg-core";
import type { ChecklistSnapshotRow, ChecklistSnapshot } from "@kenkaiiii/gg-protocol";
export type { ChecklistSnapshotRow, ChecklistSnapshot };

export type ReadGitState = (cwd: string, signal?: AbortSignal) => Promise<GitState>;

async function currentGitState(
  cwd: string,
  gitState: ReadGitState,
  signal?: AbortSignal,
): Promise<GitState | null> {
  try {
    return await gitState(cwd, signal);
  } catch (error) {
    if (!signal?.aborted) {
      log("WARN", "checklist", "Could not read Git state for the snapshot", {
        error: String(error),
      });
    }
    return null;
  }
}

/** Read-only snapshot shared by the app and the agent tool. */
export async function readChecklistSnapshot(
  cwd: string,
  now: Date,
  signal?: AbortSignal,
  gitState: ReadGitState = readGitState,
): Promise<Result<ChecklistSnapshot>> {
  const [record, detection, git, knowledgeOff] = await Promise.all([
    readChecklist(cwd, now, signal),
    detectChecklist(cwd, signal),
    currentGitState(cwd, gitState, signal),
    isKnowledgeOff(cwd),
  ]);
  if (!record.ok) return record;
  return {
    ok: true,
    value: {
      staleAfterDays: CHECKLIST_STALE_DAYS,
      knowledgeOff,
      detectionWarnings: detection.warnings,
      items: checklistView(CHECKLIST_ITEMS, record.value, now).map((row) => {
        const item = getChecklistItem(row.id);
        return {
          ...row,
          detection: detection.items[row.id] ?? null,
          runPrompt: item ? checklistRunPrompt(item, row.accepted) : null,
          changedSinceCheck: changedSinceCheck(row, git),
        };
      }),
    },
  };
}
