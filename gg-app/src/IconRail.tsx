import { CritterMark } from "./CritterMark";
import { projectCritter } from "./critter-silhouette";
import { StudioIcon, type StudioIconName } from "./studio-icons";
import type { SidebarProject } from "./useWindowSessions";

/** The kinds of session; each opens its own picker. */
export type StartMode = "code" | "chat" | "goal" | "motion";

const MODES: readonly (readonly [StartMode, StudioIconName, string])[] = [
  ["code", "term", "Code"],
  ["chat", "comment", "Chat"],
  ["goal", "goal", "Goal"],
  ["motion", "frame", "Motion"],
];

export type RailPlace = "new" | StartMode | "checklist" | "settings" | null;

export interface IconRailProps {
  readonly current: RailPlace;
  /** The narrow window's title row offers it; the rail itself doesn't. */
  readonly onNewSession: () => void;
  readonly onSearch: () => void;
  readonly onMode: (mode: StartMode) => void;
  /** Absent where there's no checklist (no code project open). */
  readonly onChecklist?: () => void;
  readonly onSettings: () => void;
  /** With the sidebar hidden, the rail lists the projects by their critters. */
  readonly projects?: readonly SidebarProject[];
  readonly onProject?: (project: SidebarProject) => void;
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
 * lights. Search, the four kinds of session, the checklist, and Settings at
 * the foot. New session lives in the sidebar (and the narrow title row).
 */
export function IconRail({
  current,
  onSearch,
  onMode,
  onChecklist,
  onSettings,
  projects,
  onProject,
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
      <i className="rsep" aria-hidden="true" />
      <RailButton
        icon="check"
        label="Project checklist"
        current={current === "checklist"}
        onClick={onChecklist}
        disabled={!onChecklist}
      />
      {projects && projects.length > 0 && (
        <>
          <i className="rsep" aria-hidden="true" />
          {projects.map((p) => (
            <button
              key={p.path}
              type="button"
              className="rbtn"
              aria-label={p.busy ? `${p.name}, working` : p.name}
              title={p.name}
              onClick={() => onProject?.(p)}
            >
              <CritterMark critter={projectCritter(p.path)} size={18} walking={p.busy} />
            </button>
          ))}
        </>
      )}
      <span className="rgrow" />
      <RailButton
        icon="gear"
        label="Settings"
        current={current === "settings"}
        onClick={onSettings}
      />
    </nav>
  );
}
