import { useEffect, useId, useState } from "react";
import { Modal } from "./Modal";
import { ModalDismissButton } from "./modal-embed";
import { createProject, getSettings } from "./agent";
import { Field, FormActions, FormField, Pill, SetNote } from "./settings-ui";

interface Props {
  onClose: () => void;
  /** Called with the new folder once it exists; the caller opens a session there. */
  onCreated: (cwd: string) => void;
}

/** Normalize freeform input toward a valid folder name (lowercase, dashes). */
export function projectSlug(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** The sidebar's "New" project: names a folder in the projects folder and creates it. */
export function NewProjectModal({ onClose, onCreated }: Props): React.ReactElement {
  const [name, setName] = useState("");
  const [root, setRoot] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nameId = useId();
  const hintId = useId();

  useEffect(() => {
    let cancelled = false;
    void getSettings().then((s) => {
      if (!cancelled && s) setRoot(s.projectsRoot);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const slug = projectSlug(name);
  const canCreate = slug.length > 0 && !busy;

  async function create(): Promise<void> {
    if (!canCreate) return;
    setBusy(true);
    setError(null);
    try {
      onCreated(await createProject(slug));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  return (
    <Modal title="New project" onClose={onClose}>
      <FormField
        label="Name"
        htmlFor={nameId}
        hintId={hintId}
        hint={
          <>
            Creates{" "}
            <span className="cs-form-path">
              {root ? `${root.replace(/[\\/]+$/, "")}/` : ""}
              {slug || "…"}
            </span>
          </>
        }
      >
        <Field
          id={nameId}
          wide
          value={name}
          placeholder="my-project"
          aria-describedby={hintId}
          data-modal-initial-focus
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void create();
          }}
        />
      </FormField>
      {error && <SetNote tone="bad">{error}</SetNote>}
      <FormActions>
        <ModalDismissButton onClick={onClose}>Cancel</ModalDismissButton>
        <Pill primary disabled={!canCreate} onClick={() => void create()}>
          {busy ? "Creating…" : "Create"}
        </Pill>
      </FormActions>
    </Modal>
  );
}
