import { StudioIcon, type StudioIconName } from "./studio-icons";

/** The kinds of session; each opens its own picker. */
export type StartMode = "code" | "chat" | "goal" | "motion";

const MODES: readonly (readonly [StartMode, StudioIconName, string])[] = [
  ["code", "term", "Code"],
  ["chat", "comment", "Chat"],
  ["goal", "goal", "Goal"],
  ["motion", "frame", "Motion"],
];

export type RailPlace = "new" | StartMode | "settings" | null;

export interface IconRailProps {
  readonly current: RailPlace;
  /** The narrow window's title row offers it; the rail itself doesn't. */
  readonly onNewSession: () => void;
  readonly onSearch: () => void;
  readonly onMode: (mode: StartMode) => void;
  readonly onSettings: () => void;
  /** The provider's usage window, a ring above Settings; null hides it. */
  readonly usage?: RailUsage | null;
}

export interface RailUsage {
  readonly label: string;
  readonly percent: number;
  /** The full readout: provider, window, percent and reset. */
  readonly title: string;
}

/** Usage as a ring that fills like the Deck's meters; the numbers are in its tooltip. */
function UsageRing({ label, percent, title }: RailUsage): React.ReactElement {
  const p = Math.round(Math.min(100, Math.max(0, percent)));
  return (
    <div
      className="rusage"
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={p}
      aria-valuetext={title}
      title={title}
      data-hot={p >= 80 || undefined}
    >
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
        <circle className="rusage-track" cx="12" cy="12" r="9" />
        <circle
          className="rusage-arc"
          cx="12"
          cy="12"
          r="9"
          pathLength={100}
          strokeDasharray={`${p} 100`}
        />
      </svg>
    </div>
  );
}

function RailButton({
  icon,
  label,
  current,
  onClick,
  disabled,
}: {
  readonly icon: StudioIconName;
  readonly label: string;
  readonly current?: boolean;
  readonly onClick?: () => void;
  readonly disabled?: boolean;
}): React.ReactElement {
  return (
    <button
      type="button"
      className="rbtn"
      aria-label={label}
      title={label}
      aria-current={current ? "true" : undefined}
      disabled={disabled}
      onClick={onClick}
    >
      <StudioIcon name={icon} size={18} />
    </button>
  );
}

/**
 * The 52px rail on the left: its 36px buttons sit centred under the traffic
 * lights. Search, the four kinds of session, and Settings at
 * the foot. New session lives in the sidebar (and the narrow title row).
 */
export function IconRail({
  current,
  onSearch,
  onMode,
  onSettings,
  usage = null,
}: IconRailProps): React.ReactElement {
  return (
    <nav className="rail" aria-label="Sections">
      <RailButton icon="search" label="Search sessions" onClick={onSearch} />
      <i className="rsep" aria-hidden="true" />
      {MODES.map(([mode, icon, name]) => (
        <RailButton
          key={mode}
          icon={icon}
          label={name}
          current={current === mode}
          onClick={() => onMode(mode)}
        />
      ))}
      <span className="rgrow" />
      {usage && <UsageRing {...usage} />}
      <RailButton
        icon="gear"
        label="Settings"
        current={current === "settings"}
        onClick={onSettings}
      />
    </nav>
  );
}
