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
  readonly onDone: (title: string) => void;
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
      .then((saved) => {
        onDone(saved);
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
          data-modal-initial-focus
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
 * Confirm deleting one session. Delete closes the dialog at once: the caller
 * hides the row and trashes it in the background (trashSessions).
 */
export function DeleteSessionModal({
  title,
  onClose,
  onConfirm,
}: {
  readonly title: string;
  readonly onClose: () => void;
  readonly onConfirm: () => void;
}): React.ReactElement {
  return (
    <Modal title="Delete session?" onClose={onClose}>
      <SetNote>
        {`“${title}” and its saved images leave your session lists. The files move to GG Coder's trash folder (~/.gg/trash), so you can still restore them by hand.`}
      </SetNote>
      <FormActions>
        <ModalDismissButton onClick={onClose}>Cancel</ModalDismissButton>
        <Pill
          primary
          onClick={() => {
            onConfirm();
            onClose();
          }}
        >
          Delete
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

/** One of several sessions to delete; `blocked` says why it can't go now, and it is left. */
export interface DeleteTarget {
  readonly path: string;
  readonly title: string;
  /** This window's own session: the window moves off it first. */
  readonly here: boolean;
  readonly blocked: string | null;
}

/** What a delete did: the files trashed, and the sessions that stayed. */
export interface TrashResult {
  readonly deleted: readonly string[];
  readonly failed: readonly DeleteTarget[];
}

/**
 * Trash sessions once their dialog has closed: the one open here is left
 * first, then each goes in turn. A toast says how it went; it never names a
 * session, whose title can be a whole first prompt.
 */
export async function trashSessions(
  targets: readonly DeleteTarget[],
  leaveHere?: () => Promise<void>,
): Promise<TrashResult> {
  try {
    if (targets.some((s) => s.here)) await leaveHere?.();
  } catch (e: unknown) {
    toast(`Couldn't leave the open session: ${reason(e)}`, "error");
    return { deleted: [], failed: targets };
  }
  const deleted: string[] = [];
  const failed: DeleteTarget[] = [];
  let firstReason = "";
  for (const s of targets) {
    try {
      await trashSession(s.path);
      forgetSession(s.path);
      markRead(s.path);
      deleted.push(s.path);
    } catch (e: unknown) {
      failed.push(s);
      firstReason ||= reason(e);
    }
  }
  if (failed.length === 0)
    toast(
      deleted.length === 1 ? "Session deleted." : `${deleted.length} sessions deleted.`,
      "success",
    );
  else
    toast(
      targets.length === 1
        ? `Couldn't delete it: ${firstReason}`
        : `Deleted ${deleted.length} of ${targets.length}. Couldn't delete the rest: ${firstReason}`,
      "error",
    );
  return { deleted, failed };
}

/** Confirm deleting several sessions; blocked ones are named and left alone. */
export function DeleteSessionsModal({
  sessions,
  onClose,
  onConfirm,
}: {
  readonly sessions: readonly DeleteTarget[];
  readonly onClose: () => void;
  /** The ones that can go; the caller hides and trashes them (trashSessions). */
  readonly onConfirm: (targets: readonly DeleteTarget[]) => void;
}): React.ReactElement {
  const skipped = sessions.filter((s) => s.blocked !== null);
  const left = sessions.filter((s) => s.blocked === null);
  const n = left.length;
  const named = n === 1 ? `“${left[0]!.title}”` : `These ${n} sessions`;
  return (
    <Modal title={n === 1 ? "Delete session?" : `Delete ${n} sessions?`} onClose={onClose}>
      {n > 0 ? (
        <SetNote>
          {`${named} and their saved images leave your session lists. The files move to GG Coder's trash folder (~/.gg/trash), so you can still restore them by hand.`}
        </SetNote>
      ) : (
        <SetNote>None of these can be deleted right now.</SetNote>
      )}
      {skipped.length > 0 && (
        <SetNote>
          {`${skipped.length === 1 ? "1 stays" : `${skipped.length} stay`}: ${skipped
            .map((s) => `“${s.title}” (${s.blocked})`)
            .join(", ")}.`}
        </SetNote>
      )}
      <FormActions>
        <ModalDismissButton onClick={onClose}>Cancel</ModalDismissButton>
        <Pill
          primary
          disabled={n === 0}
          onClick={() => {
            onConfirm(left);
            onClose();
          }}
        >
          {n === 1 ? "Delete" : `Delete ${n}`}
        </Pill>
      </FormActions>
    </Modal>
  );
}
