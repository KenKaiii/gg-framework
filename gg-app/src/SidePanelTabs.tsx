import { useRef } from "react";
import { SolarIcon } from "./SolarIcon";
import { stepTab, type SidePanelTab } from "./side-panel";
import type { LiveKeyState } from "./WorkspaceHeaderActions";
import { pluralize } from "./workspace-title";
import "./SidePanel.css";

export interface SidePanelTabItem<T extends string> {
  id: T;
  label: string;
  /** The tooltip: what the tab shows. */
  title: string;
  /** A status mark ahead of the label (the preview's live dot). */
  lead?: React.ReactNode;
  /** A count after the label; null or undefined for none. */
  count?: number | null;
  /** What the count means, read out with it ("2 uncommitted files"). */
  countLabel?: string;
}

/**
 * A side panel's tab row: equal-width tabs (arrow keys move between them and
 * show the one they land on), then a close key when there's an onClose.
 */
export function SidePanelTabs<T extends string>({
  label,
  tabs,
  selected,
  idPrefix,
  panelId,
  closeLabel,
  className,
  onSelect,
  onClose,
}: {
  /** Names the tab list for screen readers. */
  label: string;
  tabs: ReadonlyArray<SidePanelTabItem<T>>;
  selected: T;
  /** Prefixes each tab's id: `<prefix>-<tab>`. */
  idPrefix: string;
  /** The tab panel the tabs control, when there is one element for it. */
  panelId?: string;
  /** The close key's accessible name, e.g. "Close the side panel". */
  closeLabel?: string;
  /** Extra class on the row, e.g. "sp-subtabs" for tabs inside a tab. */
  className?: string;
  onSelect: (tab: T) => void;
  /** Leave out for a row with no close key. */
  onClose?: () => void;
}): React.ReactElement {
  const rowRef = useRef<HTMLDivElement>(null);
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    const next = stepTab(
      tabs.map((t) => t.id),
      selected,
      event.key,
    );
    if (next === null) return;
    event.preventDefault();
    onSelect(next);
    const at = tabs.findIndex((t) => t.id === next);
    rowRef.current
      ?.querySelectorAll<HTMLButtonElement>("[role=tab]")
      [at]?.focus({ preventScroll: true });
  };
  return (
    <div
      className={className ? `sp-tabs ${className}` : "sp-tabs"}
      // The panel's own tab row may sit in the title strip, so it drags the window.
      data-tauri-drag-region={onClose ? "" : undefined}
    >
      <div
        ref={rowRef}
        className="sp-tablist"
        role="tablist"
        aria-label={label}
        onKeyDown={onKeyDown}
      >
        {tabs.map((tab) => {
          const on = tab.id === selected;
          const counted = tab.count !== null && tab.count !== undefined;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`${idPrefix}-${tab.id}`}
              className="key sp-tab"
              aria-selected={on}
              aria-label={counted ? `${tab.label}, ${tab.countLabel ?? tab.count}` : undefined}
              aria-controls={panelId}
              tabIndex={on ? 0 : -1}
              title={tab.title}
              onClick={() => onSelect(tab.id)}
            >
              {tab.lead}
              <span className="sp-tab-label">{tab.label}</span>
              {counted && <span className="sp-tab-n">{tab.count}</span>}
            </button>
          );
        })}
      </div>
      {onClose && (
        <button
          type="button"
          className="key sp-icon"
          aria-label={closeLabel ?? "Close"}
          title="Close"
          onClick={onClose}
        >
          <SolarIcon name="close" size={14} />
        </button>
      )}
    </div>
  );
}

/** The code window's side panel tabs: App · GG's view · Map · Git, each with its status. */
export function CodePanelTabs({
  tab,
  live,
  mapCount,
  gitCount,
  showPreview = true,
  showMap,
  showGit,
  onSelect,
  onClose,
}: {
  tab: SidePanelTab;
  /** The preview's state, for the App tab's dot. */
  live: LiveKeyState;
  /** Map boxes that need a look; null before the map is read. */
  mapCount: number | null;
  /** Uncommitted files; null outside a git repo. */
  gitCount: number | null;
  /** Goal windows have no preview: Git only. */
  showPreview?: boolean;
  showMap: boolean;
  showGit: boolean;
  onSelect: (tab: SidePanelTab) => void;
  onClose: () => void;
}): React.ReactElement {
  const tabs: Array<SidePanelTabItem<SidePanelTab>> = [];
  if (showPreview)
    tabs.push(
      {
        id: "app",
        label: "App",
        title: "Your app, live",
        lead:
          live === "none" ? undefined : (
            <span className="lk-dot" data-pv={live} aria-hidden="true" />
          ),
      },
      { id: "agent", label: "GG's view", title: "What GG's browser or device shows" },
    );
  if (showMap)
    tabs.push({
      id: "map",
      label: "Map",
      title: "The feature map: what needs fixing, feature by feature",
      count: mapCount || null,
      countLabel: `${mapCount} need a look`,
    });
  if (showGit)
    tabs.push({
      id: "git",
      label: "Git",
      title: "Changes, branches, pull requests and issues",
      count: gitCount || null,
      countLabel: pluralize(gitCount ?? 0, "uncommitted file", "uncommitted files"),
    });
  return (
    <SidePanelTabs
      label="Side panel"
      tabs={tabs}
      selected={tab}
      idPrefix="side-panel"
      closeLabel="Close the side panel"
      onSelect={onSelect}
      onClose={onClose}
    />
  );
}
