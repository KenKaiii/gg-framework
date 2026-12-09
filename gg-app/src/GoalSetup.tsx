import { useId, useState } from "react";
import { GOAL_WORDS, usePiece } from "./AsciiHero";
import { createGoal, selectProject } from "./agent";
import { asciiFluidStyle } from "./ascii-metrics";
import { GoalContextPicker, type ContextPick } from "./GoalContextPicker";
import { GoalInstructionsField } from "./GoalInstructionsField";
import { Field, FormActions, FormField, Pill, SetNote, TextArea } from "./settings-ui";
import { useHomeBackgroundEnabled } from "./home-background";
import { dissolve, dissolveIntro, meta as dissolveMeta } from "./vendor/ascii-rest/dissolve";

/** Mirrors the sidecar's limits in ggcoder `core/goals-store.ts`. */
const NAME_MAX = 15;
const GOAL_MAX = 2000;

const ROWS = 9;

/** Columns for the longest word set on the left, with the dissolve's own margin. */
function bannerCols(): number {
  const used = GOAL_WORDS.map((word) =>
    Math.max(
      ...dissolve({ words: [word], cols: 160, rows: ROWS, align: "start" })(-0.5)
        .split("\n")
        .map((line) => line.trimEnd().length),
    ),
  );
  return Math.max(...used) + 6;
}
const BANNER_COLS = bannerCols();

interface Props {
  /** Called after the goal exists and this window is pointed at it. */
  onChosen: (cwd: string) => void;
}

/**
 * The New goal form (once a modal), as a panel centred on the page: a name,
 * the objective in a sentence or two, and optional folders/files for context
 * and standing instructions. Creating it opens the goal.
 */
export function GoalSetup({ onChosen }: Props): React.ReactElement {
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
  const [banner] = useState(() =>
    dissolve({ words: GOAL_WORDS, cols: BANNER_COLS, rows: ROWS, align: "start" }),
  );
  // NEW GOAL condenses from dust on arrival, then cycles.
  const [intro] = useState(() =>
    dissolveIntro({ words: GOAL_WORDS, cols: BANNER_COLS, rows: ROWS, align: "start" }),
  );
  // Plays like Home's hero: still with reduced motion or Settings → Effects off.
  const bannerRef = usePiece(banner, dissolveMeta.fps, !useHomeBackgroundEnabled(), true, intro);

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
    <div className="goal-setup">
      <div className="goal-setup-panel">
        <h2 className="goal-setup-title">
          <span className="sr-only">New goal</span>
          {/* Shrinks with the panel (container units), so it fits any window. */}
          <pre
            ref={bannerRef}
            className="ascii"
            aria-hidden="true"
            style={asciiFluidStyle(3, BANNER_COLS, 1)}
          />
        </h2>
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
            autoFocus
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

        {error && <SetNote tone="bad">{error}</SetNote>}
        <FormActions>
          <Pill primary disabled={!canCreate} onClick={() => void create()}>
            {busy ? "Creating…" : "Create goal"}
          </Pill>
        </FormActions>
      </div>
    </div>
  );
}
