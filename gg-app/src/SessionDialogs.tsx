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
      .then(() => {
        forgetSession(path);
        markRead(path);
        toast("Session deleted.", "success");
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

/** One of several sessions to delete; `blocked` says why it can't go now, and it is left. */
export interface DeleteTarget {
  readonly path: string;
  readonly title: string;
  /** This window's own session: the window moves off it first. */
  readonly here: boolean;
  readonly blocked: string | null;
}

/**
 * Delete several saved sessions: each goes to `~/.gg/trash` in turn. Ones that
 * can't go now are left and said so; if any fail, the rest still go and the
 * dialog stays open on the ones that failed.
 */
export function DeleteSessionsModal({
  sessions,
  onClose,
  onDone,
  beforeDeleteHere,
}: {
  readonly sessions: readonly DeleteTarget[];
  readonly onClose: () => void;
  /** Some were deleted: refresh the lists, with their paths. */
  readonly onDone: (deleted: readonly string[]) => void;
  /** One of them is open here: move the window off it first. */
  readonly beforeDeleteHere?: () => Promise<void>;
}): React.ReactElement {
  const skipped = sessions.filter((s) => s.blocked !== null);
  const [left, setLeft] = useState<readonly DeleteTarget[]>(() =>
    sessions.filter((s) => s.blocked === null),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const n = left.length;
  const remove = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    const failed: DeleteTarget[] = [];
    const deleted: string[] = [];
    let firstReason = "";
    try {
      if (left.some((s) => s.here)) await beforeDeleteHere?.();
    } catch (e: unknown) {
      setError(`Couldn't leave the open session: ${reason(e)}`);
      setBusy(false);
      return;
    }
    for (const s of left) {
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
    if (deleted.length > 0) onDone(deleted);
    if (failed.length === 0) {
      toast(
        deleted.length === 1 ? "Session deleted." : `${deleted.length} sessions deleted.`,
        "success",
      );
      onClose();
      return;
    }
    setLeft(failed);
    setError(
      `Deleted ${deleted.length} of ${deleted.length + failed.length}. Couldn't delete ${failed
        .map((s) => `“${s.title}”`)
        .join(", ")}: ${firstReason}`,
    );
    setBusy(false);
  };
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
      {error && <SetNote tone="bad">{error}</SetNote>}
      <FormActions>
        <ModalDismissButton onClick={onClose}>Cancel</ModalDismissButton>
        <Pill primary disabled={busy || n === 0} onClick={() => void remove()}>
          {busy ? "Deleting…" : error ? "Try again" : n === 1 ? "Delete" : `Delete ${n}`}
        </Pill>
      </FormActions>
    </Modal>
  );
}
