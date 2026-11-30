import { useId, useState } from "react";
import { Modal } from "./Modal";
import { ModalDismissButton } from "./modal-embed";
import { deleteGoal, renameSession, trashSession } from "./agent";
import { Field, FormActions, FormField, Pill, SetNote } from "./settings-ui";
import { forgetGoal, forgetSession } from "./session-marks";
import { markRead } from "./session-unread";
import { toast } from "./toast";

/** The longest title the app saves (the session lists show the same). */
const TITLE_MAX = 80;

const reason = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Rename a saved session: one field, saved as the session's title. */
export function RenameSessionModal({
  path,
  title,
  onClose,
  onDone,
}: {
  readonly path: string;
  readonly title: string;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): React.ReactElement {
  const [value, setValue] = useState(title);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = useId();
  const next = value.replace(/\s+/g, " ").trim();
  const canSave = next.length > 0 && next !== title && !busy;
  const save = (): void => {
    if (!canSave) return;
    setBusy(true);
    setError(null);
    renameSession(path, next)
      .then(() => {
        onDone();
        onClose();
      })
      .catch((e: unknown) => {
        setError(`Couldn't rename it: ${reason(e)}`);
        setBusy(false);
      });
  };
  return (
    <Modal title="Rename session" onClose={onClose}>
      <FormField label="Title" htmlFor={id} count={`(${Array.from(next).length} of ${TITLE_MAX})`}>
        <Field
          id={id}
          wide
          value={value}
          maxLength={TITLE_MAX}
          autoFocus
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              save();
            }
          }}
        />
      </FormField>
      {error && <SetNote tone="bad">{error}</SetNote>}
      <FormActions>
        <ModalDismissButton onClick={onClose}>Cancel</ModalDismissButton>
        <Pill primary disabled={!canSave} onClick={save}>
          {busy ? "Saving…" : "Rename"}
        </Pill>
      </FormActions>
    </Modal>
  );
}

/**
 * Delete a saved session: its whole conversation goes to `~/.gg/trash`, so it
 * can be brought back by moving the files out again.
 */
export function DeleteSessionModal({
  path,
  title,
  onClose,
  onDone,
  beforeDelete,
}: {
  readonly path: string;
  readonly title: string;
  readonly onClose: () => void;
  readonly onDone: () => void;
  /** It's open here: move the window off it first, so nothing writes it again. */
  readonly beforeDelete?: () => Promise<void>;
}): React.ReactElement {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const remove = (): void => {
    setBusy(true);
    setError(null);
    (beforeDelete?.() ?? Promise.resolve())
      .then(() => trashSession(path))
      .then((folder) => {
        forgetSession(path);
        markRead(path);
        toast(`Deleted “${title}”. It's kept in ${folder}`, "success", 8000);
        onDone();
        onClose();
      })
      .catch((e: unknown) => {
        setError(`Couldn't delete it: ${reason(e)}`);
        setBusy(false);
      });
  };
  return (
    <Modal title="Delete session?" onClose={onClose}>
      <SetNote>
        {`“${title}” and its saved images leave your session lists. The files move to GG Coder's trash folder (~/.gg/trash), so you can still restore them by hand.`}
      </SetNote>
      {error && <SetNote tone="bad">{error}</SetNote>}
      <FormActions>
        <ModalDismissButton onClick={onClose}>Cancel</ModalDismissButton>
        <Pill primary disabled={busy} onClick={remove}>
          {busy ? "Deleting…" : "Delete"}
        </Pill>
      </FormActions>
    </Modal>
  );
}

/** Delete a goal: its folder and coordinator sessions. Attached folders stay put. */
export function DeleteGoalModal({
  id,
  name,
  onClose,
  onDone,
}: {
  readonly id: string;
  readonly name: string;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): React.ReactElement {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const remove = (): void => {
    setBusy(true);
    setError(null);
    deleteGoal(id)
      .then(() => {
        forgetGoal(id);
        toast(`Deleted \u201c${name}\u201d.`, "success");
        onDone();
        onClose();
      })
      .catch((e: unknown) => {
        setError(`Couldn't delete it: ${reason(e)}`);
        setBusy(false);
      });
  };
  return (
    <Modal title="Delete goal?" onClose={onClose}>
      <SetNote>
        {`\u201c${name}\u201d and its conversation are deleted. Your attached folders and files are not touched. This can\u2019t be undone.`}
      </SetNote>
      {error && <SetNote tone="bad">{error}</SetNote>}
      <FormActions>
        <ModalDismissButton onClick={onClose}>Cancel</ModalDismissButton>
        <Pill primary disabled={busy} onClick={remove}>
          {busy ? "Deleting\u2026" : "Delete"}
        </Pill>
      </FormActions>
    </Modal>
  );
}
