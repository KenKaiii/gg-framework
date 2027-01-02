import { useId, useState } from "react";
import { Modal } from "./Modal";
import { ModalDismissButton } from "./modal-embed";
import { Field, FormActions, FormField, Pill, SetNote } from "./settings-ui";

const reason = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** One name to type: a new section, or a channel's new name. */
export function PlayNameModal({
  title,
  label,
  initial = "",
  max,
  action,
  onSave,
  onClose,
}: {
  readonly title: string;
  readonly label: string;
  readonly initial?: string;
  readonly max: number;
  readonly action: string;
  readonly onSave: (value: string) => Promise<void>;
  readonly onClose: () => void;
}): React.ReactElement {
  const [value, setValue] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = useId();
  const next = value.replace(/\s+/g, " ").trim();
  const canSave = next.length > 0 && next !== initial && !busy;
  const save = (): void => {
    if (!canSave) return;
    setBusy(true);
    setError(null);
    onSave(next)
      .then(onClose)
      .catch((e: unknown) => {
        setError(reason(e));
        setBusy(false);
      });
  };
  return (
    <Modal title={title} onClose={onClose}>
      <FormField label={label} htmlFor={id} count={`(${Array.from(next).length} of ${max})`}>
        <Field
          id={id}
          wide
          value={value}
          maxLength={max}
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
          {busy ? "Saving…" : action}
        </Pill>
      </FormActions>
    </Modal>
  );
}

/** Are you sure: one sentence, and the action's own word on its key. */
export function PlayConfirmModal({
  title,
  message,
  action,
  onConfirm,
  onClose,
}: {
  readonly title: string;
  readonly message: string;
  readonly action: string;
  readonly onConfirm: () => Promise<void>;
  readonly onClose: () => void;
}): React.ReactElement {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const confirm = (): void => {
    setBusy(true);
    setError(null);
    onConfirm()
      .then(onClose)
      .catch((e: unknown) => {
        setError(reason(e));
        setBusy(false);
      });
  };
  return (
    <Modal title={title} onClose={onClose}>
      <SetNote>{message}</SetNote>
      {error && <SetNote tone="bad">{error}</SetNote>}
      <FormActions>
        <ModalDismissButton onClick={onClose}>Cancel</ModalDismissButton>
        <Pill primary disabled={busy} onClick={confirm}>
          {busy ? "Working…" : action}
        </Pill>
      </FormActions>
    </Modal>
  );
}

/** Projects one channel can have (the engine's PLAY_CHANNEL_FOLDERS_MAX). */
export const CHANNEL_PROJECTS_MAX = 20;

export const folderName = (path: string): string =>
  path.split(/[\\/]/).filter(Boolean).pop() ?? path;
