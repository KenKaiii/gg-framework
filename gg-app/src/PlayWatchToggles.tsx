import type { PlayWatch } from "./agent";
import type { PlayWatchAcross } from "./play-watch";

const WATCHERS: readonly { key: keyof PlayWatch; label: string; what: string }[] = [
  { key: "ci", label: "CI", what: "CI runs" },
  { key: "pr", label: "PRs", what: "pull requests" },
];

/**
 * A project's two watcher switches, CI and PRs: keys with Autopilot's small
 * track, lit while that watcher is on. For all projects at once a switch can
 * be mixed (its knob halfway); flipping it turns that watcher on for all.
 */
export function PlayWatchToggles({
  name,
  watch,
  disabled = false,
  onChange,
}: {
  /** The project's name, or "all projects". */
  readonly name: string;
  readonly watch: { readonly ci: PlayWatchAcross; readonly pr: PlayWatchAcross };
  readonly disabled?: boolean;
  readonly onChange: (watch: Partial<PlayWatch>) => void;
}): React.ReactElement {
  return (
    <span className="pw-keys" role="group" aria-label={`Watchers for ${name}`}>
      {WATCHERS.map(({ key, label, what }) => {
        const state = watch[key];
        return (
          <button
            key={key}
            type="button"
            className="key pw-key"
            role="switch"
            // A switch has no mixed state: some-on reads as off, the title says which.
            aria-checked={state === true}
            data-mixed={state === "mixed" || undefined}
            aria-label={`Watch ${label} in ${name}`}
            title={
              state === true
                ? `Watching ${what}`
                : state === "mixed"
                  ? `Watching ${what} in some projects: turn on to watch all`
                  : `Not watching ${what}`
            }
            disabled={disabled}
            onClick={() => onChange({ [key]: state !== true })}
          >
            {label}
            <span className="key-switch" aria-hidden="true" />
          </button>
        );
      })}
    </span>
  );
}
