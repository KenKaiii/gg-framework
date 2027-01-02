import { useId, useState } from "react";
import { Modal } from "./Modal";
import { ModalDismissButton } from "./modal-embed";
import { createGoal, selectProject } from "./agent";
import { GoalContextPicker, type ContextPick } from "./GoalContextPicker";
import { GoalInstructionsField } from "./GoalInstructionsField";
import { Field, FormActions, FormField, Pill, SetNote, TextArea } from "./settings-ui";
/** Mirrors the sidecar's limits in ggcoder `core/goals-store.ts`. */
const NAME_MAX = 15;
const GOAL_MAX = 2000;

interface Props {
  readonly onClose: () => void;
  readonly onChosen: (cwd: string) => void;
}

export function GoalSetup({ onClose, onChosen }: Props): React.ReactElement {
  const [name, setName] = useState("");
  const [goal, setGoal] = useState("");
  const [context, setContext] = useState<ContextPick[]>([]);
  const [instructions, setInstructions] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nameId = useId();
  const nameCountId = useId();
  const goalId = useId();
  const canCreate = name.trim().length > 0 && goal.trim().length > 0 && !busy;

  async function create(): Promise<void> {
    if (!canCreate) return;
    setBusy(true);
    setError(null);
    try {
      const created = await createGoal({
        name: name.trim(),
        goal: goal.trim(),
        context: context.map((c) => c.path),
        instructions: instructions.trim(),
      });
      // A goal opens as its own coordinator session in a fresh conversation.
      await selectProject(created.path);
      onChosen(created.path);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  return (
    <Modal
      title="New goal"
      className="goal-modal"
      animateDismiss={!busy}
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <div className="goal-modal-body">
        <FormField
          label="Name"
          htmlFor={nameId}
          aside={<span id={nameCountId}>{`${name.length}/${NAME_MAX}`}</span>}
        >
          <Field
            id={nameId}
            wide
            value={name}
            maxLength={NAME_MAX}
            aria-describedby={nameCountId}
            placeholder="Checkout speed"
            disabled={busy}
            data-modal-initial-focus=""
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void create();
            }}
          />
        </FormField>

        <FormField label="Goal" htmlFor={goalId}>
          <TextArea
            id={goalId}
            value={goal}
            maxLength={GOAL_MAX}
            rows={3}
            disabled={busy}
            placeholder="Get checkout loading under one second on mobile"
            onChange={(e) => setGoal(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void create();
            }}
          />
        </FormField>

        <GoalContextPicker
          value={context}
          onChange={setContext}
          disabled={busy}
          onError={setError}
        />

        <GoalInstructionsField value={instructions} onChange={setInstructions} disabled={busy} />
      </div>
      {error && <SetNote tone="bad">{error}</SetNote>}
      <FormActions>
        <ModalDismissButton disabled={busy} onClick={onClose}>
          Cancel
        </ModalDismissButton>
        <Pill primary disabled={!canCreate} onClick={() => void create()}>
          {busy ? "Creating…" : "Create goal"}
        </Pill>
      </FormActions>
    </Modal>
  );
}
