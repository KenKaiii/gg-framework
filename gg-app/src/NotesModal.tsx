import { useRef } from "react";
import { Modal } from "./Modal";
import { TextArea } from "./settings-ui";

/**
 * Free-form notes modal. A single large, scrollable textarea the user can jot
 * anything into — there's no agent involvement. The body is owned here; the
 * caller persists the value (keyed per project) via `onChange`.
 */
interface Props {
  value: string;
  onChange: (value: string) => void;
  onClose: () => void;
}

export function NotesModal({ value, onChange, onClose }: Props): React.ReactElement {
  // Drop the caret at the end of any existing notes when the modal opens; only
  // on that first focus, so a later click still lands where it was aimed.
  const placedCaret = useRef(false);

  return (
    <Modal title="Your notes" onClose={onClose} className="notes-modal">
      {/* `notes-input` gives the notebook its full height over the field's default. */}
      <TextArea
        autoFocus
        onFocus={(e) => {
          if (placedCaret.current) return;
          placedCaret.current = true;
          const el = e.currentTarget;
          el.setSelectionRange(el.value.length, el.value.length);
        }}
        className="notes-input"
        aria-label="Your notes"
        rows={20}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        spellCheck={true}
      />
    </Modal>
  );
}
