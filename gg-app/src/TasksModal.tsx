import { XIcon } from "@phosphor-icons/react";
import { Modal } from "./Modal";
import type { ProjectTask } from "./agent";
import { FormActions, Pill, SetNote, SetRow, Val } from "./settings-ui";

/**
 * Task list modal. Mirrors the CLI's task pane: shows every project task with
 * its status, lets the user run one task (fresh session, end-to-end) or run all
 * pending tasks sequentially, and delete tasks. The agent loop streams progress
 * back into the transcript — this modal just kicks things off and reflects the
 * live status updates pushed via the `tasks_list` SSE event.
 */
interface Props {
  tasks: readonly ProjectTask[];
  /** True while the agent is running (task or chat) — disables run actions. */
  running: boolean;
  onRun: (id: string) => void;
  onRunAll: () => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}

const STATUS: Record<
  ProjectTask["status"],
  { label: string; glyph?: string; tone?: "ok" | "ask" | "bad" }
> = {
  pending: { label: "Pending" },
  "in-progress": { label: "Running", glyph: "?", tone: "ask" },
  done: { label: "Done", glyph: "✓", tone: "ok" },
};

export function TasksModal({
  tasks,
  running,
  onRun,
  onRunAll,
  onDelete,
  onClose,
}: Props): React.ReactElement {
  const pending = tasks.filter((t) => t.status !== "done");
  const hasPending = pending.length > 0;

  return (
    <Modal title="Tasks" onClose={onClose}>
      {tasks.length === 0 ? (
        <SetNote>No tasks yet. Ask the agent to add tasks, then run them here.</SetNote>
      ) : (
        <>
          {tasks.map((task) => {
            const status = STATUS[task.status];
            return (
              <SetRow
                key={task.id}
                name={<span title={task.prompt}>{task.title}</span>}
                desc={
                  <Val glyph={status.glyph} tone={status.tone}>
                    {status.label}
                  </Val>
                }
                on={task.status === "in-progress"}
              >
                {task.status !== "done" && (
                  <Pill
                    disabled={running}
                    title="Run this task in a fresh session"
                    onClick={() => onRun(task.id)}
                  >
                    Run
                  </Pill>
                )}
                <Pill
                  className="icon"
                  aria-label={`Delete ${task.title}`}
                  title="Delete task"
                  onClick={() => onDelete(task.id)}
                >
                  <XIcon size={12} weight="bold" aria-hidden="true" />
                </Pill>
              </SetRow>
            );
          })}
          <FormActions>
            <Pill
              primary
              disabled={running || !hasPending}
              title={
                hasPending
                  ? "Run all pending tasks, one fresh session each"
                  : "No pending tasks to run"
              }
              onClick={onRunAll}
            >
              {`Run all (${pending.length})`}
            </Pill>
          </FormActions>
        </>
      )}
    </Modal>
  );
}
