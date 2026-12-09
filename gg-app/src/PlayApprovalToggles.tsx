import type { PlayRiskyKind } from "./agent";
import { SolarIcon } from "./SolarIcon";
import type { SolarIconName } from "./solar-icons";

/** Each kind of risky step a coder stops for, in the sidecar's order. */
export const APPROVALS: readonly {
  kind: PlayRiskyKind;
  label: string;
  what: string;
  detail: string;
  icon: SolarIconName;
}[] = [
  { kind: "push", label: "Pushes", what: "pushes", detail: "git push to any remote", icon: "send" },
  {
    kind: "merge",
    label: "Merges",
    what: "merges",
    detail: "git merge and gh pr merge",
    icon: "branch",
  },
  {
    kind: "branch-delete",
    label: "Branch deletes",
    what: "branch deletes",
    detail: "Deleting a local or remote branch",
    icon: "trash",
  },
  {
    kind: "install",
    label: "Installs",
    what: "installs",
    detail: "Installing new packages",
    icon: "download",
  },
  {
    kind: "deps",
    label: "Dependency edits",
    what: "dependency edits",
    detail: "Editing package.json, requirements.txt, go.mod and the like",
    icon: "file",
  },
  {
    kind: "env",
    label: ".env edits",
    what: ".env edits",
    detail: "Editing .env files",
    icon: "key",
  },
];

/**
 * A channel's approvals as the projects' outlined list: one row per kind of
 * risky step, its name over what it covers, and an Ask switch built like the
 * watcher keys. Lit, coders ask first; off, they take it without asking.
 */
export function PlayApprovalToggles({
  channelName,
  allowed,
  disabled = false,
  onChange,
}: {
  readonly channelName: string;
  /** Kinds this channel allows without asking. */
  readonly allowed: readonly PlayRiskyKind[];
  readonly disabled?: boolean;
  readonly onChange: (allow: Partial<Record<PlayRiskyKind, boolean>>) => void;
}): React.ReactElement {
  return (
    <div role="group" aria-label={`Approvals in #${channelName}`}>
      <ul className="pp-list" aria-label="Approvals">
        {APPROVALS.map(({ kind, label, what, detail, icon }) => {
          const asks = !allowed.includes(kind);
          return (
            <li key={kind} className="pp-row">
              <div className="pp-main">
                <span className="pp-lead">
                  <SolarIcon name={icon} />
                  <span className="pp-text">
                    <b className="trunc">{label}</b>
                    <span className="trunc">{detail}</span>
                  </span>
                </span>
                <span className="pw-keys">
                  <button
                    type="button"
                    className="key pw-key"
                    role="switch"
                    aria-checked={asks}
                    aria-label={`Ask before ${what}`}
                    title={
                      asks
                        ? `Coders ask before ${what}: turn off to always allow them in #${channelName}`
                        : `Coders take ${what} without asking in #${channelName}`
                    }
                    disabled={disabled}
                    onClick={() => onChange({ [kind]: asks })}
                  >
                    Ask
                    <span className="key-switch" aria-hidden="true" />
                  </button>
                </span>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
