import { useId, useState } from "react";
import { Modal } from "./Modal";
import { ModalDismissButton } from "./modal-embed";
import { createProject, selectProject } from "./agent";
import { Field, FormActions, FormField, Pill, SetNote } from "./settings-ui";

interface Props {
  /** Where new projects are created — shown so the user knows the destination. */
  projectsRoot: string;
  onClose: () => void;
  /** Called after the project is created + this window re-pointed at it. */
  onCreated: (cwd: string) => void;
}

/** Normalize freeform input toward a valid folder name (lowercase, dashes). */
function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function NewProjectModal({ projectsRoot, onClose, onCreated }: Props): React.ReactElement {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nameId = useId();
  const hintId = useId();

  const slug = slugify(name);
  const canCreate = slug.length > 0 && !busy;

  async function create(): Promise<void> {
    if (!canCreate) return;
    setBusy(true);
    setError(null);
    try {
      const cwd = await createProject(slug);
      await selectProject(cwd);
      onCreated(cwd);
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
              {projectsRoot}/{slug || "…"}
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
          autoFocus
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
