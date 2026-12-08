// Checklist items whose Check button runs a setup command that writes files,
// instead of the report-only check prompt.
const CHECKLIST_SETUP_RUNS: ReadonlyMap<string, { command: string; tooltip: string }> = new Map([
  [
    "agent-setup",
    { command: "/init", tooltip: "Run /init to create or update project instructions" },
  ],
  [
    "knowledge",
    { command: "/knowledge", tooltip: "Run /knowledge to create or update project knowledge" },
  ],
]);

export function checklistSetupRun(id: string): { command: string; tooltip: string } | null {
  return CHECKLIST_SETUP_RUNS.get(id) ?? null;
}
