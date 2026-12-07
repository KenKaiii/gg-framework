import type { PlayWatch } from "./agent";
import type { PlayWatchAcross } from "./play-watch";

const WATCHERS: readonly { key: keyof PlayWatch; label: string; what: string }[] = [
  { key: "ci", label: "CI", what: "CI runs" },
  { key: "pr", label: "PRs", what: "pull requests" },
];

/**
 * A project's two watcher keys, CI and PRs: pressed while that watcher is on.
 * For all projects at once a key can be mixed; pressing it turns it on for all.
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
            aria-pressed={state}
            aria-label={`Watch ${label} in ${name}`}
            title={
              state === true
                ? `Watching ${what}: press to stop`
                : state === "mixed"
                  ? `Watching ${what} in some projects: press to watch all`
                  : `Watch ${what}`
            }
            disabled={disabled}
            onClick={() => onChange({ [key]: state !== true })}
          >
            <span className="pw-dot" aria-hidden="true" />
            {label}
          </button>
        );
      })}
    </span>
  );
}
