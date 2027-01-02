import { useRef, useState } from "react";
import { useContextMenu } from "./ContextMenu";
import type { IconName } from "./icons";
import type { GitSection } from "./GitPane";
import { Icon } from "./Icon";
import { stepTab } from "./side-panel";
import { pluralize } from "./workspace-title";
import "./SidePanel.css";

export interface SidePanelTabItem<T extends string> {
  id: T;
  label: string;
  compactLabel?: string;
  /** The tooltip: what the tab shows. */
  title: string;
  ariaLabel?: string;
  /** A status mark ahead of the label (the preview's live dot). */
  lead?: React.ReactNode;
  /** A count after the label; null or undefined for none. */
  count?: number | null;
  /** What the count means, read out with it ("2 uncommitted files"). */
  countLabel?: string;
}

/**
 * A side panel's tab row: stable tabs (arrow keys move between them and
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
  toolRail = false,
  onSelect,
  onClose,
}: {
  /** Names the tab list for screen readers. */
  label: string;
  tabs: ReadonlyArray<SidePanelTabItem<T>>;
  toolRail?: boolean;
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
          const count = tab.count;
          const counted = count !== null && count !== undefined;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`${idPrefix}-${tab.id}`}
              className="key sp-tab"
              data-dust={toolRail ? undefined : "off"}
              data-primary={(toolRail && on) || undefined}
              aria-selected={on}
              data-compact-label={tab.compactLabel}
              aria-label={
                tab.ariaLabel ?? (counted ? `${tab.label}, ${tab.countLabel ?? count}` : tab.label)
              }
              aria-controls={panelId}
              tabIndex={on ? 0 : -1}
              title={toolRail ? `${tab.label} — ${tab.title}` : tab.title}
              onClick={() => onSelect(tab.id)}
            >
              {tab.lead}
              <span className="sp-tab-label">{tab.label}</span>
              {counted && (
                <span className="sp-tab-n" data-large={count >= 100 || undefined}>
                  {toolRail && count > 999 ? "999+" : count}
                </span>
              )}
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
          <Icon name="close" size={14} />
        </button>
      )}
    </div>
  );
}

export type CodeView = GitSection | "app" | "agent" | "map";

const VIEWS: Record<
  CodeView,
  { label: string; compactLabel?: string; icon: IconName; title: string }
> = {
  changes: { label: "Changes", icon: "term", title: "Files changed since the last commit" },
  app: { label: "App", icon: "window", title: "Preview your app" },
  agent: {
    label: "GG's view",
    compactLabel: "GG",
    icon: "eye",
    title: "What GG's browser or device shows",
  },
  map: { label: "Map", icon: "goal", title: "The feature map" },
  branches: { label: "Branches", icon: "branch", title: "Switch or start a branch" },
  pulls: { label: "Pull requests", compactLabel: "PRs", icon: "diff", title: "Open pull requests" },
  issues: { label: "Issues", icon: "issue", title: "Open issues" },
};

export function CodePanelTabs({
  selected,
  live,
  mapCount,
  gitCount,
  pullCount,
  issueCount,
  showGit,
  github,
  expanded,
  onExpand,
  onSelect,
  onClose,
}: {
  selected: CodeView;
  live?: "live" | "starting" | "off" | "stopped" | "none";
  mapCount: number | null;
  gitCount: number | null;
  pullCount?: number | null;
  issueCount?: number | null;
  showGit: boolean;
  github: boolean;
  expanded: boolean;
  onExpand?: () => void;
  onSelect: (view: CodeView) => void;
  onClose: () => void;
}): React.ReactElement {
  const views: CodeView[] = [];
  if (showGit) {
    views.push("changes", "branches");
    if (github) views.push("pulls", "issues");
  }
  if (live) views.push("app", "agent", "map");
  const counts: Partial<Record<CodeView, { count: number; countLabel: string }>> = {};
  if (pullCount)
    counts.pulls = {
      count: pullCount,
      countLabel: pluralize(pullCount, "open pull request", "open pull requests"),
    };
  if (issueCount)
    counts.issues = {
      count: issueCount,
      countLabel: pluralize(issueCount, "open issue", "open issues"),
    };
  if (mapCount) counts.map = { count: mapCount, countLabel: `${mapCount} need a look` };
  const item = (id: CodeView): SidePanelTabItem<CodeView> => {
    const { label, icon, compactLabel } = VIEWS[id];
    const changed =
      id === "changes" && gitCount
        ? `, ${gitCount} uncommitted ${gitCount === 1 ? "file" : "files"}`
        : "";
    const status = id === "app" && live !== "none" && live !== "off" ? live : undefined;
    const title = status ? `Preview ${status}` : VIEWS[id].title;
    return {
      id,
      label,
      compactLabel,
      title: counts[id] ? `${title} (${counts[id].count})` : title + changed,
      ariaLabel: changed ? label + changed : undefined,
      lead: (
        <span className="sp-tool-icon" aria-hidden="true">
          <Icon name={icon} />
          {status && <span className="lk-dot" data-pv={status} />}
        </span>
      ),
      ...counts[id],
    };
  };
  return (
    <OpenPanelTabs
      label="Side panel"
      idPrefix="side-panel"
      pinned={views.map(item)}
      selected={selected}
      expanded={expanded}
      onExpand={onExpand}
      onSelect={onSelect}
      onClose={onClose}
    />
  );
}

export function OpenPanelTabs<T extends string>({
  pinned,
  more = [],
  expanded,
  onExpand,
  onClose,
  closeLabel = "Close the side panel",
  ...row
}: Omit<React.ComponentProps<typeof SidePanelTabs<T>>, "tabs" | "onClose" | "toolRail"> & {
  pinned: readonly SidePanelTabItem<T>[];
  more?: readonly SidePanelTabItem<T>[];
  expanded: boolean;
  onExpand?: () => void;
  onClose: () => void;
}): React.ReactElement {
  const { open, menu } = useContextMenu();
  const [extra, setExtra] = useState<T | null>(null);
  const { selected, onSelect, idPrefix } = row;
  // Keep the last optional tab when switching back to a pinned one.
  const slot = more.find((t) => t.id === selected) ?? more.find((t) => t.id === extra);
  if ((slot?.id ?? null) !== extra) setExtra(slot?.id ?? null);
  const resize = expanded ? "Restore split view" : "Expand panel";
  return (
    <div className="open-tabs" data-tauri-drag-region>
      <div className="open-track" data-tauri-drag-region>
        <SidePanelTabs {...row} toolRail tabs={slot ? [...pinned, slot] : pinned} />
        {more.length > 0 && (
          <button
            type="button"
            className="ghost"
            title="Open another view"
            aria-label="Open another view"
            aria-haspopup="menu"
            aria-expanded={Boolean(menu)}
            onClick={(event) =>
              open(
                event,
                "Open another view",
                more.map(({ id, label, lead }) => ({
                  label,
                  icon: lead,
                  checked: id === selected ? true : undefined,
                  onSelect: () => {
                    onSelect(id);
                    requestAnimationFrame(() =>
                      document.getElementById(`${idPrefix}-${id}`)?.focus({ preventScroll: true }),
                    );
                  },
                })),
                { under: true },
              )
            }
          >
            <Icon name="add" />
          </button>
        )}
        {menu}
      </div>
      <div className="head-keys">
        {onExpand && (
          <button
            type="button"
            className="ghost"
            title={resize}
            aria-label={resize}
            onClick={onExpand}
          >
            <span className="expand-mark" data-restore={expanded || undefined}>
              <Icon name="right" size={11} />
              <Icon name="right" size={11} />
            </span>
          </button>
        )}
        <button
          type="button"
          className="ghost"
          title="Hide panel"
          aria-label={closeLabel}
          onClick={onClose}
        >
          <Icon name="panel" />
        </button>
      </div>
    </div>
  );
}
