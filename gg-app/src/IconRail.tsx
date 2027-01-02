import { memo, type ReactNode } from "react";
import { modKey } from "./SideTop";
import { BrandMark } from "./AppBrand";
import { AppearanceButton } from "./AppearanceButton";
import { DotCritter } from "./DotCritter";
import { Icon } from "./Icon";
import type { IconName } from "./icons";
import { arrangeList, moveInList, useListOrder } from "./list-order";
import { usePinDrag, type PinHandleProps, type PinItemProps } from "./usePinDrag";
import { LEAD_CRITTER } from "./play-skin";

/** The kinds of session; each opens its own picker. */
export type StartMode = "play" | "code" | "chat" | "goal" | "motion";

const MODES: readonly (readonly [StartMode, IconName, string])[] = [
  ["play", "room", "Play"],
  ["code", "term", "Code"],
  ["chat", "comment", "Chat"],
  ["goal", "goal", "Goal"],
  ["motion", "frame", "Motion"],
];

const MODE_KEYS = MODES.map(([mode]) => mode);

/** The compose key is named for the mode it starts. */
export const NEW_LABEL: Readonly<Record<StartMode, string>> = {
  play: "New channel",
  code: "New session",
  chat: "New chat",
  goal: "New goal",
  motion: "New video",
};

export type RailPlace = "home" | "new" | StartMode | "settings" | null;

export interface IconRailProps {
  readonly current: RailPlace;
  readonly onHome: () => void;
  /** Starts one of the mode the sidebar shows; the narrow title row offers it too. */
  readonly onNewSession: (event?: React.MouseEvent) => void;
  /** The compose key’s accessible name for that mode. */
  readonly newLabel?: string;
  readonly onMode: (mode: StartMode) => void;
  readonly onSettings: () => void;
  /** The What's new key just above Settings; absent hides it. */
  readonly onWhatsNew?: () => void;
  /** Modes with a session that finished while nobody was looking: each gets a dot. */
  readonly unread?: ReadonlySet<StartMode>;
  /** The phone app key above Settings; absent hides it. */
  readonly onPhoneApp?: () => void;
  /** Not opened yet: the key wears a dot so people notice the app exists. */
  readonly phoneAppNew?: boolean;
  readonly showNew?: boolean;
  /** Under the modes: the hidden sidebar's projects (ProjectStrip). */
  readonly strip?: ReactNode;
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
  drag,
}: {
  readonly icon?: IconName;
  readonly drag?: PinItemProps & PinHandleProps;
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
      {...drag}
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
      {face ?? (icon && <Icon name={icon} size={14} />)}
      {unread && <i className="rbtn-dot" aria-hidden="true" />}
    </button>
  );
}

export function NewSessionButton({
  current,
  onNewSession,
  newLabel = NEW_LABEL.code,
  compact = false,
}: Pick<IconRailProps, "current" | "onNewSession" | "newLabel"> & {
  compact?: boolean;
}): React.ReactElement {
  const mod = modKey();
  return (
    <button
      type="button"
      className={compact ? "ghost" : "rbtn"}
      aria-label={newLabel}
      title={`${newLabel} (${mod.glyph}N)`}
      aria-keyshortcuts={`${mod.aria}+N`}
      aria-current={current === "new" || undefined}
      onClick={onNewSession}
    >
      <Icon name="compose" size={compact ? 14 : 16} />
    </button>
  );
}

export const IconRail = memo(function IconRail(props: IconRailProps): React.ReactElement {
  const { current, onMode, onSettings, onWhatsNew, unread, onPhoneApp, phoneAppNew, strip } = props;
  const order = arrangeList(MODE_KEYS, useListOrder("rail"));
  const drag = usePinDrag((group, key, target, after) =>
    moveInList(group, MODE_KEYS, key, target, after),
  );
  return (
    <>
      <div className="rail-island">
        {props.showNew !== false && (
          <>
            <NewSessionButton {...props} />
            <i className="rsep" aria-hidden="true" />
          </>
        )}
        <div className="rail-modes">
          <RailButton
            label="GG Home"
            face={<BrandMark />}
            current={current === "home"}
            onClick={props.onHome}
          />
          {order.map((key) => {
            const [mode, icon, name] = MODES.find(([mode]) => mode === key)!;
            return (
              <RailButton
                key={mode}
                drag={{ ...drag.item("rail", mode), ...drag.handle("rail", mode) }}
                icon={icon}
                face={mode === "play" ? <DotCritter critter={LEAD_CRITTER} size={20} /> : undefined}
                label={name}
                current={current === mode}
                unread={unread?.has(mode)}
                onClick={() => onMode(mode)}
              />
            );
          })}
        </div>
      </div>
      {strip && (
        <>
          <i className="rsep" aria-hidden="true" />
          {strip}
        </>
      )}
      <span className="rgrow" />
      <AppearanceButton rail />
      {onPhoneApp && (
        <RailButton
          icon="phone"
          label="GG Coder for iPhone"
          unread={phoneAppNew}
          unreadNote="new"
          onClick={onPhoneApp}
        />
      )}
      {onWhatsNew && <RailButton icon="gift" label="What's new" onClick={onWhatsNew} />}
      <RailButton
        icon="gear"
        label="Settings"
        current={current === "settings"}
        onClick={onSettings}
      />
    </>
  );
});
