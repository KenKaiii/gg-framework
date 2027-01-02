import { useId, useState } from "react";
import { Modal } from "./Modal";
import { ModalDismissButton } from "./modal-embed";
import {
  DEFAULT_GIT_BOOTSTRAP_OPTIONS,
  buildGitBootstrapPrompt,
  type GitBootstrapOptions,
} from "./init-git-prompt";
import {
  Choice,
  Field,
  FormActions,
  FormField,
  Pill,
  SetNote,
  SetRow,
  Switch,
} from "./settings-ui";

interface Props {
  /** Default repository name (e.g. the project folder name). */
  defaultName: string;
  onClose: () => void;
  /** Called with the assembled instruction for the agent to act on. */
  onInitialize: (prompt: string) => void;
}

type Visibility = "private" | "public";

const VISIBILITY_OPTIONS: readonly (readonly [Visibility, string])[] = [
  ["private", "Private"],
  ["public", "Public"],
];

/** Normalize freeform input toward a valid GitHub repo name. */
function slugify(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Collects everything the agent needs to initialize git + create a remote in
 * one pass (visibility + repo name + bootstrap toggles), so the agent never has
 * to stop and ask the user mid-run. On Initialize we hand a single complete
 * instruction to the existing prompt path.
 *
 * The CI/protection/CLAUDE.md steps are generated, not copied from GitHub's
 * starter workflows — those are stale and unhardened (no permissions,
 * no concurrency, no timeouts, naive matrices). The agent detects the stack
 * from manifests on disk and emits the cheap-by-construction variant:
 * one Linux job, least-privilege token, stale-run cancellation, hard timeout.
 */
export function InitGitModal({ defaultName, onClose, onInitialize }: Props): React.ReactElement {
  const [name, setName] = useState(defaultName);
  const [visibility, setVisibility] = useState<Visibility>("private");
  const [options, setOptions] = useState<GitBootstrapOptions>(DEFAULT_GIT_BOOTSTRAP_OPTIONS);

  const nameId = useId();
  const slugHintId = useId();
  const slug = slugify(name);
  const showSlug = slug !== name.trim() && slug.length > 0;
  const canInit = slug.length > 0;

  function toggle(key: keyof GitBootstrapOptions): void {
    setOptions((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  function initialize(): void {
    if (!canInit) return;
    onInitialize(buildGitBootstrapPrompt({ slug, visibility, options }));
  }

  const bootstrapToggles: Array<{ key: keyof GitBootstrapOptions; label: string }> = [
    { key: "ci", label: "CI workflow + Dependabot" },
    { key: "protection", label: "Branch protection" },
    { key: "agents", label: "CLAUDE.md" },
  ];

  return (
    <Modal title="Initialize Git" onClose={onClose}>
      <SetNote>
        Sets up git for this project, creates a GitHub repository, and configures CI for its stack.
      </SetNote>

      <FormField
        label="Repository name"
        htmlFor={nameId}
        hintId={slugHintId}
        hint={
          showSlug && (
            <>
              Will use <span className="cs-form-path">{slug}</span>
            </>
          )
        }
      >
        <Field
          id={nameId}
          wide
          value={name}
          placeholder="my-project"
          data-modal-initial-focus
          aria-describedby={showSlug ? slugHintId : undefined}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") initialize();
          }}
        />
      </FormField>

      <FormField label="Visibility">
        <Choice
          label="Visibility"
          value={visibility}
          options={VISIBILITY_OPTIONS}
          onChange={setVisibility}
        />
      </FormField>

      <FormField label="Also set up">
        {bootstrapToggles.map(({ key, label }) => (
          <SetRow key={key} name={label} on={options[key]}>
            <Switch checked={options[key]} label={label} onChange={() => toggle(key)} />
          </SetRow>
        ))}
      </FormField>

      <FormActions>
        <ModalDismissButton onClick={onClose}>Cancel</ModalDismissButton>
        <Pill primary disabled={!canInit} onClick={initialize}>
          Initialize
        </Pill>
      </FormActions>
    </Modal>
  );
}
