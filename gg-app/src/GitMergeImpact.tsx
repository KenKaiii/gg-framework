import { useState } from "react";
import { getGitMergeImpact, type GitMergeImpact as Impact, type GitSelection } from "./agent";

// ui-design: keep middot-join — matches the adjacent Git review file and status rows.
function Task({ task }: { task: Impact["tasks"][number] }) {
  if (task.status === "not-checked") {
    return (
      <p>
        <strong>
          <bdi>{task.task}</bdi> · Not checked
        </strong>{" "}
        — {task.reason}
      </p>
    );
  }
  const groups = [
    ["New conflict", task.newConflicts],
    ["Existing conflict", task.existingConflicts],
    ["Conflict resolved", task.resolvedConflicts],
    ["Overlap only", task.overlapOnly],
  ] as const;
  return (
    <div>
      <strong>
        <bdi>{task.task}</bdi>
        {groups.every(([, files]) => !files.length) && " · Clear"}
      </strong>
      {task.uncommitted && " · Includes uncommitted work"}
      {groups.map(([label, files]) =>
        files.map((file) => (
          <div key={`${label}:${file}`}>
            {label} · <bdi>{file}</bdi>
          </div>
        )),
      )}
    </div>
  );
}

export function GitMergeImpact({ selection }: { selection: GitSelection }) {
  const [result, setResult] = useState<Impact | "busy" | "failed">();
  async function check() {
    setResult("busy");
    try {
      setResult(await getGitMergeImpact(selection));
    } catch {
      setResult("failed");
    }
  }
  return (
    <div className="merge-impact">
      <button
        type="button"
        className="key key-sm"
        disabled={result === "busy"}
        onClick={() => void check()}
      >
        {result === "busy" ? "Checking…" : result ? "Recheck merge impact" : "Merge impact"}
      </button>
      <div
        role="status"
        aria-live="polite"
        tabIndex={typeof result === "object" && result.tasks.length ? 0 : undefined}
      >
        {result === "busy"
          ? "Comparing sibling worktrees…"
          : result === "failed"
            ? "Not checked. Refresh the staged patch and try again. Git merge-tree support is required."
            : result &&
              (result.tasks.length ? (
                <>
                  <p>Selected staged changes compared with the current commit</p>
                  {result.tasks.map((task, i) => (
                    <Task key={`${task.task}:${i}`} task={task} />
                  ))}
                </>
              ) : (
                "No sibling worktrees to check."
              ))}
      </div>
    </div>
  );
}
