import { memo } from "react";
import { DotCritter } from "./DotCritter";
import { SolarIcon } from "./SolarIcon";
import type { SolarIconName } from "./solar-icons";
import { LEAD_CRITTER } from "./play-skin";

/** The kinds of session; each opens its own picker. */
export type StartMode = "play" | "code" | "chat" | "goal" | "motion";

const MODES: readonly (readonly [StartMode, SolarIconName, string])[] = [
  ["play", "room", "Play"],
  ["code", "term", "Code"],
  ["chat", "comment", "Chat"],
  ["goal", "goal", "Goal"],
  ["motion", "frame", "Motion"],
];

/** The rail's + key, named for the mode it starts. */
export const NEW_LABEL: Readonly<Record<StartMode, string>> = {
  play: "New channel",
  code: "New session",
  chat: "New chat",
  goal: "New goal",
  motion: "New video",
};

export type RailPlace = "new" | StartMode | "settings" | null;

export interface IconRailProps {
  readonly current: RailPlace;
  /** Starts one of the mode the sidebar shows; the narrow title row offers it too. */
  /** The click, when there is one: Play opens its New menu under it. */
  readonly onNewSession: (event?: React.MouseEvent) => void;
  /** The + key's name for that mode (NEW_LABEL). */
  readonly newLabel?: string;
  readonly onMode: (mode: StartMode) => void;
  readonly onSettings: () => void;
  /** Modes with a session that finished while nobody was looking: each gets a dot. */
  readonly unread?: ReadonlySet<StartMode>;
  /** The provider's usage window, a ring above Settings; null hides it. */
  readonly usage?: RailUsage | null;
  /** The phone app key above Settings; absent hides it. */
  readonly onPhoneApp?: () => void;
  /** Not opened yet: the key wears a dot so people notice the app exists. */
  readonly phoneAppNew?: boolean;
}

export interface RailUsage {
  readonly label: string;
  readonly percent: number;
  /** The full readout: window and percent, then a line with provider and reset. */
  readonly title: string;
}

/** Usage as the Deck's ░▓ meter: the percent over a row of cells; the rest is in its tooltip. */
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
      data-tip="split"
      data-hot={p >= 80 || undefined}
    >
      <span className="rusage-v" aria-hidden="true">
        {p}
        <small>%</small>
      </span>
      <span className="rusage-bar" aria-hidden="true" style={{ "--p": p } as React.CSSProperties} />
    </div>
  );
}

function RailButton({
  icon,
  face,
  label,
  current,
  onClick,
  disabled,
  unread,
  unreadNote = "something finished",
}: {
  readonly icon: SolarIconName;
  /** Drawn instead of the icon (Play shows the Lead's face). */
  readonly face?: React.ReactNode;
  readonly label: string;
  readonly current?: boolean;
  readonly onClick?: (event: React.MouseEvent) => void;
  readonly disabled?: boolean;
  readonly unread?: boolean;
  /** What the dot means, read after the name. */
  readonly unreadNote?: string;
}): React.ReactElement {
  return (
    <button
      type="button"
      className="rbtn"
      aria-label={label}
      aria-description={
        unread
          ? unreadNote === "something finished"
            ? "Something finished here since you last looked"
            : unreadNote
          : undefined
      }
      title={unread ? `${label} · ${unreadNote}` : label}
      aria-current={current ? "true" : undefined}
      data-unread={unread || undefined}
      disabled={disabled}
      onClick={onClick}
    >
      {face ?? <SolarIcon name={icon} size={18} />}
      {unread && <i className="rbtn-dot" aria-hidden="true" />}
    </button>
  );
}

/**
 * The 52px rail on the left: its 36px buttons sit centred under the traffic
 * lights. New (named for the mode), Play, the four kinds of session, and the phone
 * app and Settings at the foot. Search lives in the sidebar's header.
 */
/** Memoized, like the sidebar: it changes far less often than the app re-renders. */
export const IconRail = memo(function IconRail({
  current,
  onNewSession,
  newLabel = NEW_LABEL.code,
  onMode,
  onSettings,
  unread,
  usage = null,
  onPhoneApp,
  phoneAppNew = false,
}: IconRailProps): React.ReactElement {
  return (
    <nav className="rail" aria-label="Sections">
      <RailButton icon="plus" label={newLabel} current={current === "new"} onClick={onNewSession} />
      <i className="rsep" aria-hidden="true" />
      {MODES.map(([mode, icon, name]) => (
        <RailButton
          key={mode}
          icon={icon}
          face={mode === "play" ? <DotCritter critter={LEAD_CRITTER} size={20} /> : undefined}
          label={name}
          current={current === mode}
          unread={unread?.has(mode)}
          onClick={() => onMode(mode)}
        />
      ))}
      <span className="rgrow" />
      {usage && <UsageRing {...usage} />}
      {onPhoneApp && (
        <RailButton
          icon="phone"
          label="GG Coder for iPhone"
          unread={phoneAppNew}
          unreadNote="new"
          onClick={onPhoneApp}
        />
      )}
      <RailButton
        icon="gear"
        label="Settings"
        current={current === "settings"}
        onClick={onSettings}
      />
    </nav>
  );
});
