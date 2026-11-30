import { Modal } from "./Modal";
import { ModalDismissButton } from "./modal-embed";
import { FormActions, Pill, SetNote } from "./settings-ui";

interface Props {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

/**
 * Centered yes/no confirmation built on the shared Modal. Presentational — the
 * caller owns what "confirm" does. Used for destructive/irreversible actions
 * like starting a new session (which clears the current transcript).
 */
export function ConfirmModal({
  title,
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  busy = false,
  onConfirm,
  onClose,
}: Props): React.ReactElement {
  return (
    <Modal title={title} onClose={onClose}>
      <SetNote>{message}</SetNote>
      <FormActions>
        <ModalDismissButton onClick={onClose}>{cancelLabel}</ModalDismissButton>
        <Pill primary disabled={busy} onClick={onConfirm}>
          {busy ? "\u2026" : confirmLabel}
        </Pill>
      </FormActions>
    </Modal>
  );
}
