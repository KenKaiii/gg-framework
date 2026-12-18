import { useEffect, useId, useState } from "react";
import type { PlayChannelState, PlayRiskyKind, PlayWatch } from "./agent";
import { allWatch, applyWatch, projectWatchOf } from "./play-watch";
import { PlayWatchToggles } from "./PlayWatchToggles";
import { PlayApprovalToggles } from "./PlayApprovalToggles";
import { PaneHead, PreviewDivider, type HeadTarget } from "./AppPreview";
import { OpenPanelTabs } from "./SidePanelTabs";
import { pluralize } from "./workspace-title";
import { Icon } from "./Icon";
import { CHANNEL_PROJECTS_MAX, folderName } from "./PlayDialogs";
import { TextArea } from "./settings-ui";
import { PlayMemorySection } from "./PlayMemorySection";

const reason = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const ABOUT_MAX = 600;
const NO_STEPS: readonly PlayRiskyKind[] = [];
/** The title row's Space key: opens the channel's Space pane; it steps aside while the pane shows. */
export function PlayProjectsKey({
  open,
  onToggle,
}: {
  readonly open: boolean;
  readonly onToggle: () => void;
}): React.ReactElement {
  const action = open ? "Hide the space" : "Show the space";
  return (
    <button
      type="button"
      id="play-projects-key"
      className="key key-sm"
      aria-expanded={open}
      aria-label={`Space. ${action}`}
      title={action}
      onClick={onToggle}
    >
      <Icon name="panel" />
      Space
    </button>
  );
}

/** The Space pane's tabs. */
export type PlaySpaceTab = "projects" | "memory" | "approvals";
/** One project: its name over the first line of its description; it opens in place to edit that. */
function PaneRow({
  path,
  about,
  reading,
  watch,
  open,
  busy,
  fresh,
  onWatch,
  onToggle,
  onSave,
  onRefresh,
  onRemove,
}: {
  readonly path: string;
  readonly about: string | undefined;
  readonly reading: boolean;
  readonly watch: PlayWatch;
  readonly open: boolean;
  readonly busy: boolean;
  /** Added while the pane showed: it fades in. */
  readonly fresh: boolean;
  readonly onWatch: (watch: Partial<PlayWatch>) => void;
  readonly onToggle: () => void;
  readonly onSave: (text: string) => Promise<void>;
  readonly onRefresh: () => void;
  readonly onRemove: () => void;
}): React.ReactElement {
  const id = useId();
  const [draft, setDraft] = useState(about ?? "");
  const [shown, setShown] = useState(about);
  // A fresh read replaces the draft.
  if (about !== shown) {
    setShown(about);
    setDraft(about ?? "");
  }
  const name = folderName(path);
  const next = draft.trim();
  const changed = next.length > 0 && next !== (about ?? "");
  const sub = reading
    ? "Reading…"
    : about === undefined
      ? "Not read yet"
      : (about.split("\n")[0] ?? "");
  return (
    <li className="pp-row" data-open={open || undefined} data-fresh={fresh || undefined}>
      <div className="pp-main">
        <button
          type="button"
          className="pp-hit"
          aria-expanded={open}
          aria-label={`${name}, ${reading ? "reading" : "edit its description"}`}
          title={path}
          disabled={about === undefined}
          onClick={() => {
            if (!open) setDraft(about ?? "");
            onToggle();
          }}
        >
          <Icon name="folder" />
          <span className="pp-text">
            <b className="trunc">{name}</b>
            <span className="trunc" data-reading={reading || undefined}>
              {sub}
            </span>
          </span>
        </button>
        <span className="pp-acts">
          <button
            type="button"
            className="pp-icon"
            data-dust=""
            aria-label={`Read ${name} again`}
            title="Read it again"
            disabled={busy || reading || about === undefined}
            onClick={onRefresh}
          >
            <Icon name="reload" />
          </button>
          <button
            type="button"
            className="pp-icon"
            data-dust=""
            aria-label={`Remove ${name}`}
            title="Remove"
            disabled={busy}
            onClick={onRemove}
          >
            <Icon name="close" size={14} />
          </button>
        </span>
        {/* Watchers sit on the row's right edge; its hover keys come in before them. */}
        <PlayWatchToggles name={name} watch={watch} onChange={onWatch} />
      </div>
      {open && (
        <div className="pp-edit">
          <label className="sr-only" htmlFor={id}>
            {`About ${name}`}
          </label>
          <TextArea
            id={id}
            rows={5}
            value={draft}
            maxLength={ABOUT_MAX}
            disabled={busy}
            autoFocus
            // Autofocus puts the caret at the end and scrolls there: open at the top instead.
            ref={(el) => {
              if (el && el.dataset.opened !== "1") {
                el.dataset.opened = "1";
                el.setSelectionRange(0, 0);
                el.scrollTop = 0;
              }
            }}
            onChange={(e) => setDraft(e.target.value)}
          />
          <div className="pp-edit-acts">
            <button type="button" className="key key-sm" onClick={onToggle}>
              Cancel
            </button>
            <button
              type="button"
              className="key key-sm primary"
              disabled={busy || !changed}
              onClick={() => void onSave(next).then(onToggle, () => {})}
            >
              Save
            </button>
          </div>
        </div>
      )}
    </li>
  );
}

/**
 * A channel's Space in the side pane (where Code shows its Feature map), in tabs:
 * Projects (one outlined list, each project's name over the first line its
 * captain routes work by; a row opens to edit that), the captain's Memory, and
 * Approvals for risky steps.
 */
export function PlayProjectsPane({
  channel,
  open,
  overlay,
  expanded = false,
  onExpand,
  toolsHost = null,
  onAdd,
  onRemove,
  onSetAbout,
  onRefresh,
  onSetWatch,
  onSetApprovals,
  onClose,
}: {
  readonly channel: Pick<
    PlayChannelState,
    | "id"
    | "name"
    | "lead"
    | "folders"
    | "about"
    | "reading"
    | "watch"
    | "projectWatch"
    | "allowSteps"
  >;
  readonly open: boolean;
  /** Narrow window: the pane lies over the chat (Esc goes back to it). */
  readonly overlay: boolean;
  readonly expanded?: boolean;
  readonly onExpand?: () => void;
  /** The window's title row when it runs across the window: the pane's tools go there, as Map's do. */
  readonly toolsHost?: HTMLElement | null;
  /** Picks folders and adds them; resolves once they're added or the pick was cancelled. */
  readonly onAdd: () => Promise<void>;
  readonly onRemove: (path: string) => Promise<void>;
  readonly onSetAbout: (path: string, text: string) => Promise<void>;
  readonly onRefresh: (path: string) => Promise<void>;
  /** Turn a project's watchers on or off, or (null) every project's. */
  readonly onSetWatch: (folder: string | null, watch: Partial<PlayWatch>) => Promise<void>;
  /** Allow a kind of risky step for good in this channel (true), or make it ask again (false). */
  readonly onSetApprovals: (allow: Partial<Record<PlayRiskyKind, boolean>>) => Promise<void>;
  readonly onClose: () => void;
}): React.ReactElement {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<PlaySpaceTab>("projects");
  const tabsId = useId();
  // The one project open to edit its description (null: none).
  const [editing, setEditing] = useState<string | null>(null);
  // Projects already here when the pane opened don't slide in; ones added after do.
  const [seen] = useState(() => new Set(channel.folders));
  const run = (change: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setError(null);
    return change()
      .catch((e: unknown) => {
        setError(reason(e));
        throw e;
      })
      .finally(() => setBusy(false));
  };
  const quiet = (change: () => Promise<void>): void => void run(change).catch(() => {});
  // A pressed watcher key shows at once; the next channel update replaces it.
  const saved = {
    folders: channel.folders,
    watch: channel.watch,
    projectWatch: channel.projectWatch,
  };
  const [pressed, setPressed] = useState<{ from: typeof saved; to: typeof saved } | null>(null);
  const watched =
    pressed &&
    pressed.from.watch === channel.watch &&
    pressed.from.projectWatch === channel.projectWatch
      ? pressed.to
      : saved;
  const setWatch = (folder: string | null, watch: Partial<PlayWatch>): void => {
    setError(null);
    setPressed({ from: saved, to: { ...watched, ...applyWatch(watched, folder, watch) } });
    void onSetWatch(folder, watch).catch((e: unknown) => {
      setPressed(null);
      setError(reason(e));
    });
  };

  // A pressed approval key shows at once too, until the channel's list changes.
  const [allowPressed, setAllowPressed] = useState<{
    from: readonly PlayRiskyKind[];
    to: readonly PlayRiskyKind[];
  } | null>(null);
  // A sidecar older than Approvals sends no list: every step asks.
  const savedSteps = channel.allowSteps ?? NO_STEPS;
  const allowed = allowPressed && allowPressed.from === savedSteps ? allowPressed.to : savedSteps;
  const setApprovals = (allow: Partial<Record<PlayRiskyKind, boolean>>): void => {
    setError(null);
    const to = [
      ...allowed.filter((k) => allow[k] !== false),
      ...(Object.keys(allow) as PlayRiskyKind[]).filter((k) => allow[k] && !allowed.includes(k)),
    ];
    setAllowPressed({ from: savedSteps, to });
    void onSetApprovals(allow).catch((e: unknown) => {
      setAllowPressed(null);
      setError(reason(e));
    });
  };

  useEffect(() => {
    if (!open || !overlay) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape" && !e.defaultPrevented) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, overlay, onClose]);

  const target: HeadTarget = toolsHost ? (open ? toolsHost : null) : "inline";
  const { folders } = channel;
  const full = folders.length >= CHANNEL_PROJECTS_MAX;
  return (
    <>
      <OpenPanelTabs<PlaySpaceTab>
        label="Space"
        pinned={[
          {
            id: "projects",
            label: "Projects",
            title: "The projects the captain sends work to",
            lead: <Icon name="folder" size={15} />,
            count: folders.length,
            countLabel: pluralize(folders.length, "project", "projects"),
          },
          {
            id: "memory",
            label: "Memory",
            title: "What the captain remembers",
            lead: <Icon name="history" size={15} />,
          },
        ]}
        more={[
          {
            id: "approvals",
            label: "Approvals",
            title: "Which risky steps ask you first",
            lead: <Icon name="shield" size={15} />,
          },
        ]}
        selected={tab}
        idPrefix={tabsId}
        panelId={`${tabsId}-panel`}
        closeLabel="Close the space"
        expanded={expanded}
        onExpand={onExpand}
        onSelect={setTab}
        onClose={onClose}
      />
      <section
        className="pv play-pane"
        aria-label={`#${channel.name}'s space`}
        data-tools-in-title={toolsHost ? "" : undefined}
      >
        {!overlay && <PreviewDivider label="Resize the projects" />}
        <PaneHead target={target} label="Space" meta={`#${channel.name}`}>
          {tab === "projects" && (
            <button
              type="button"
              className="key key-sm"
              disabled={busy || full}
              title={full ? `A channel holds up to ${CHANNEL_PROJECTS_MAX} projects` : undefined}
              onClick={() => quiet(onAdd)}
            >
              <Icon name="add" />
              Add
            </button>
          )}
        </PaneHead>
        <div className="play-pane-body">
          <div
            className="ps-panel"
            id={`${tabsId}-panel`}
            role="tabpanel"
            aria-labelledby={`${tabsId}-${tab}`}
          >
            {tab === "projects" &&
              (folders.length === 0 ? (
                <div className="play-pane-empty">
                  <p>No projects yet</p>
                  <button
                    type="button"
                    className="key primary"
                    disabled={busy}
                    onClick={() => quiet(onAdd)}
                  >
                    <Icon name="add" />
                    Add projects
                  </button>
                </div>
              ) : (
                <div className="pp-block">
                  {folders.length > 1 && (
                    <div className="pp-all">
                      <span>All projects</span>
                      <PlayWatchToggles
                        name="all projects"
                        watch={allWatch(watched)}
                        onChange={(w) => setWatch(null, w)}
                      />
                    </div>
                  )}
                  <ul className="pp-list" aria-label="Projects">
                    {folders.map((path) => (
                      <PaneRow
                        key={path}
                        path={path}
                        about={channel.about[path]}
                        reading={channel.reading.includes(path)}
                        watch={projectWatchOf(watched, path)}
                        open={editing === path}
                        busy={busy}
                        fresh={!seen.has(path)}
                        onWatch={(w) => setWatch(path, w)}
                        onToggle={() => setEditing((e) => (e === path ? null : path))}
                        onSave={(text) => run(() => onSetAbout(path, text))}
                        onRefresh={() => quiet(() => onRefresh(path))}
                        onRemove={() => quiet(() => onRemove(path))}
                      />
                    ))}
                  </ul>
                </div>
              ))}
            {tab === "projects" && folders.length > 0 && (
              <p className="play-pane-note">
                {channel.lead.name} sends each job to the project whose description fits it.
              </p>
            )}
            {tab === "memory" && (
              <PlayMemorySection
                channelId={channel.id}
                channelName={channel.name}
                leadName={channel.lead.name}
              />
            )}
            {tab === "approvals" && (
              <div className="pa-block">
                <PlayApprovalToggles
                  channelName={channel.name}
                  allowed={allowed}
                  onChange={setApprovals}
                />
                <p className="play-pane-note">
                  Lit: coders ask you first. Off: they go ahead without asking in #{channel.name}.
                </p>
              </div>
            )}
            {error && (
              <p className="play-pane-error" role="alert">
                {error}
              </p>
            )}
          </div>
        </div>
      </section>
    </>
  );
}
