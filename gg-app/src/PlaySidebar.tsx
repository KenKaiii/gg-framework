import { useRef, useState } from "react";
import {
  type PlayChannelState,
  type PlayChannelUpdateInput,
  type PlayCoderState,
  type PlayState,
  type PlayTint,
} from "./agent";
import { allWatch } from "./play-watch";
import { Pill } from "./settings-ui";
import { useContextMenu, type MenuEntry } from "./ContextMenu";
import { DotCritter, moodFor } from "./DotCritter";
import { Icon } from "./Icon";
import { matchesSession } from "./session-search";
import { SideTop } from "./SideTop";
import { NEW_LABEL } from "./IconRail";
import { StatusGlyph } from "./StatusGlyph";
import { CHANNEL_NAME_MAX } from "./PlayChannelNew";
import { PlayConfirmModal, PlayNameModal, folderName } from "./PlayDialogs";
import { inPlayOrder, movePlayChannel, usePlayOrder } from "./play-order";
import { coderCritter } from "./play-faces";
import { usePinDrag, type PinHandleProps } from "./usePinDrag";
import { useJumpKeys } from "./sidebar-jump";

export { folderName };

/** Where the window is in Play: a channel's captain, or one of its coders' sessions. */
export type PlayPlace =
  | { kind: "channel"; id: string }
  | { kind: "coder"; channelId: string; project: string; sessionPath: string | null }
  | null;

const FOLDED_KEY = "gg.play.folded";

/** Channel groups you've folded shut, by channel id. */
function readFolded(): Set<string> {
  try {
    const raw = JSON.parse(localStorage.getItem(FOLDED_KEY) ?? "[]") as unknown;
    return new Set(Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}

/** The live coder row a request belongs to, if it has one. */
function rowOf(
  channel: PlayChannelState,
  r: PlayState["requests"][number],
): PlayCoderState | undefined {
  if (r.project === null) return undefined;
  return channel.coders.find((k) =>
    k.sessionPath && r.sessionPath ? k.sessionPath === r.sessionPath : k.project === r.project,
  );
}

/** Questions on a channel's captain row: its own, and any from a coder with no live row. */
export function leadUnread(channel: PlayChannelState, requests: PlayState["requests"]): number {
  return requests.filter((r) => r.channelId === channel.id && !rowOf(channel, r)).length;
}

/** Questions one of a channel's live coders is waiting on. */
export function coderUnread(
  channel: PlayChannelState,
  coder: PlayCoderState,
  requests: PlayState["requests"],
): number {
  return requests.filter((r) => r.channelId === channel.id && rowOf(channel, r) === coder).length;
}

/** A row's second line, and the mark in front of it: turning while it runs, `?` while it asks. */
interface Preview {
  readonly text: string;
  readonly mark?: "run" | "ask";
}

function leadPreview(channel: PlayChannelState, asking: boolean): Preview {
  if (asking) return { text: "Needs you", mark: "ask" };
  if (channel.folders.length === 0) return { text: "Add projects to start" };
  if (channel.reading.length > 0) return { text: "Reading projects…", mark: "run" };
  // The project count is the row's chip.
  // A coder asking makes the channel "asking", yet the rest may still be running.
  const running = channel.coders.filter((k) => k.status === "working").length;
  if (running > 0)
    return { text: `Leading ${running} coder${running === 1 ? "" : "s"}`, mark: "run" };
  return channel.status === "working" ? { text: "Thinking", mark: "run" } : { text: "Idle" };
}

/** A live coder's line: its job's title, or what it's waiting on. */
function coderPreview(coder: PlayCoderState): Preview {
  if (coder.status === "asking") return { text: "Needs you", mark: "ask" };
  if (coder.status === "queued") return { text: `Waiting: ${coder.title}` };
  return {
    text: coder.queued > 0 ? `${coder.title} · ${coder.queued} waiting` : coder.title,
    mark: "run",
  };
}

type Dialog =
  | { kind: "rename"; channel: PlayChannelState }
  | { kind: "remove"; channel: PlayChannelState }
  | null;

import { NeedsYou, type Inbox } from "./NeedsYou";

export interface PlaySidebarProps {
  readonly inbox?: Inbox;
  readonly state: PlayState | null;
  readonly current: PlayPlace;
  /** Open a channel: its captain's conversation. */
  readonly onChannel: (channel: PlayChannelState) => void;
  /** Open a project's coder session. */
  readonly onCoder: (channel: PlayChannelState, coder: PlayCoderState) => void;
  /** Rename a channel, or turn its CI or PR watcher on or off. */
  readonly onUpdateChannel?: (id: string, input: PlayChannelUpdateInput) => Promise<void>;
  readonly onRemoveChannel?: (id: string) => Promise<void>;
  /** Open the channel with its Projects pane showing. */
  readonly onOpenProjects?: (channel: PlayChannelState) => void;
  /** Why the channels couldn't load, with a retry; null while they load or once they have. */
  readonly loadError?: string | null;
  readonly onRetry?: () => void;
  /** The list's foot, e.g. the app update key, as in Code's sidebar. */
  readonly footer?: React.ReactNode;
  /** The New channel row at the top (the rail's + while this list is beside it). */
  readonly onNewChannel?: () => void;
}

/** Play's sidebar: each channel as a foldable group, its captain first, then a coder per project. */
export function PlaySidebar({
  state,
  current,
  onChannel,
  onCoder,
  onUpdateChannel,
  onRemoveChannel,
  onOpenProjects,
  loadError = null,
  onRetry,
  inbox,
  footer,
  onNewChannel,
}: PlaySidebarProps): React.ReactElement {
  const [query, setQuery] = useState("");
  const [dialog, setDialog] = useState<Dialog>(null);
  const navRef = useRef<HTMLElement>(null);
  useJumpKeys(navRef);
  const [folded, setFolded] = useState(readFolded);
  const ctx = useContextMenu();
  const requests = state?.requests ?? [];
  const all = state?.channels;
  const channels = inPlayOrder(all ?? [], usePlayOrder());
  const q = query.trim().toLowerCase();
  // Channels reorder by drag (or Alt+Up/Down), as Code's pinned projects do; not while searching.
  const sortable = q === "" && channels.length > 1;
  const drag = usePinDrag((_group, id, target, after) =>
    movePlayChannel(
      channels.map((c) => c.id),
      id,
      target,
      after,
    ),
  );
  const groups = channels.flatMap((c) => {
    const name = `${c.name} ${c.lead.name} team lead`;
    const hit = !q || name.toLowerCase().includes(q);
    const leadCount = leadUnread(c, requests);
    const showLead =
      hit ||
      matchesSession(
        {
          title: name,
          status:
            leadCount || c.status === "asking" ? "ask" : c.status === "working" ? "run" : "idle",
        },
        q,
      );
    const coders = c.coders.filter(
      (k) =>
        hit ||
        matchesSession(
          {
            title: `${folderName(k.project)} coder ${k.title} ${k.status}`,
            status: k.status === "working" ? "run" : k.status === "asking" ? "ask" : "idle",
          },
          q,
        ) ||
        (k.status === "queued" && q === "waiting"),
    );
    return showLead || coders.length > 0 ? [{ c, leadCount, showLead, coders }] : [];
  });
  const toggleFold = (id: string): void =>
    setFolded((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      try {
        localStorage.setItem(FOLDED_KEY, JSON.stringify([...next]));
      } catch {
        /* storage blocked: the fold just isn't remembered */
      }
      return next;
    });

  const menuFor =
    (channel: PlayChannelState) =>
    (event: React.MouseEvent): void => {
      const entries: MenuEntry[] = [];
      if (onOpenProjects) {
        entries.push({
          label: "Space",
          icon: <Icon name="panel" />,
          keyHint: "S",
          onSelect: () => onOpenProjects(channel),
        });
      }
      if (onUpdateChannel) {
        // For all its projects: Stop while any one watches.
        const across = allWatch(channel);
        const ci = across.ci !== false;
        const pr = across.pr !== false;
        entries.push(
          {
            label: "Rename…",
            icon: <Icon name="pen" />,
            keyHint: "R",
            onSelect: () => setDialog({ kind: "rename", channel }),
          },
          "sep",
          {
            label: ci ? "Stop watching CI" : "Watch CI",
            icon: <Icon name={ci ? "close" : "eye"} />,
            onSelect: () => void onUpdateChannel(channel.id, { watch: { ci: !ci } }),
          },
          {
            label: pr ? "Stop watching PRs" : "Watch PRs",
            icon: <Icon name={pr ? "close" : "eye"} />,
            onSelect: () => void onUpdateChannel(channel.id, { watch: { pr: !pr } }),
          },
        );
      }
      if (onRemoveChannel) {
        if (entries.length > 0) entries.push("sep");
        entries.push({
          label: "Remove",
          icon: <Icon name="trash" />,
          keyHint: "D",
          onSelect: () => setDialog({ kind: "remove", channel }),
        });
      }
      if (entries.length > 0) ctx.open(event, `#${channel.name}`, entries);
    };

  return (
    <nav className="side play-side" aria-label="Play" ref={navRef}>
      <SideTop
        onNew={onNewChannel}
        newLabel={NEW_LABEL.play}
        searchLabel="Search channels and coders"
        query={query}
        onQuery={setQuery}
      />
      <div className="side-scroll play-list">
        {inbox && <NeedsYou {...inbox} />}
        {state === null && loadError ? (
          <div className="side-note play-load-error" role="alert">
            <p>Couldn't load the channels: {loadError}</p>
            {onRetry && <Pill onClick={onRetry}>Try again</Pill>}
          </div>
        ) : state === null ? (
          <p className="side-note">Loading the channels…</p>
        ) : channels.length === 0 ? (
          <p className="side-note">No channels yet. Choose New channel to start one.</p>
        ) : groups.length === 0 ? (
          <p className="side-note">No matches.</p>
        ) : (
          groups.map(({ c, leadCount, showLead, coders }) => {
            const open = !folded.has(c.id) || q !== "";
            return (
              <section
                key={c.id}
                className="play-folder"
                aria-label={`#${c.name}`}
                {...(sortable ? drag.item("channels", c.id) : {})}
              >
                {/* Code's own fold heading (SessionSidebar's SideLabel), chevron and all. */}
                <div className="side-label">
                  <button
                    type="button"
                    className="side-fold"
                    aria-expanded={open}
                    title={open ? `Hide #${c.name}` : `Show #${c.name}`}
                    onClick={() => toggleFold(c.id)}
                    {...(sortable ? drag.handle("channels", c.id) : {})}
                  >
                    <span className="trunc">#{c.name}</span>
                    <span className="side-fold-chev" aria-hidden="true">
                      <Icon name="chev" size={12} />
                    </span>
                  </button>
                </div>
                {open && (
                  <>
                    {showLead && (
                      <div className="play-item" onContextMenu={menuFor(c)}>
                        <PlayRow
                          // A dot in each running coder's colour: who the captain is leading.
                          crew={c.coders
                            .filter((k) => k.status === "working")
                            .map((k) => coderCritter(all, c, k.project).tint)}
                          face={
                            <DotCritter
                              critter={c.lead.critter}
                              size={46}
                              fill
                              mood={moodFor(leadCount > 0 ? "asking" : c.status)}
                            />
                          }
                          name={c.lead.name}
                          {...(c.folders.length > 0
                            ? {
                                chip: `${c.folders.length} project${c.folders.length === 1 ? "" : "s"}`,
                              }
                            : {})}
                          preview={leadPreview(c, leadCount > 0)}
                          count={leadCount}
                          current={current?.kind === "channel" && current.id === c.id}
                          onClick={() => onChannel(c)}
                          {...(sortable ? { handle: drag.handle("channels", c.id) } : {})}
                        />
                      </div>
                    )}
                    {coders.map((k) => {
                      const name = folderName(k.project);
                      const unread = coderUnread(c, k, requests);
                      // Never its captain's colour, nor any other critter's look in Play.
                      const look = coderCritter(all, c, k.project);
                      return (
                        <div key={k.project} className="play-item">
                          <CoderRow
                            face={
                              <DotCritter
                                critter={look}
                                seed={k.project}
                                size={20}
                                fill
                                mood={moodFor(unread > 0 ? "asking" : k.status)}
                              />
                            }
                            name={name}
                            preview={coderPreview(k)}
                            count={unread}
                            current={
                              current?.kind === "coder" &&
                              current.channelId === c.id &&
                              current.project === k.project &&
                              (current.sessionPath ?? null) === k.sessionPath
                            }
                            onClick={() => onCoder(c, k)}
                          />
                        </div>
                      );
                    })}
                  </>
                )}
              </section>
            );
          })
        )}
      </div>
      {footer && <div className="side-foot">{footer}</div>}
      {ctx.menu}
      {dialog?.kind === "rename" && onUpdateChannel && (
        <PlayNameModal
          title="Rename channel"
          label="Name"
          initial={dialog.channel.name}
          max={CHANNEL_NAME_MAX}
          action="Rename"
          onSave={(name) => onUpdateChannel(dialog.channel.id, { name })}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "remove" && onRemoveChannel && (
        <PlayConfirmModal
          title={`Remove #${dialog.channel.name}?`}
          message="The channel and its captain leave the sidebar. Its conversations stay saved."
          action="Remove"
          onConfirm={() => onRemoveChannel(dialog.channel.id)}
          onClose={() => setDialog(null)}
        />
      )}
    </nav>
  );
}

function PlayRow({
  crew = [],
  face,
  name,
  chip,
  preview: line,
  count,
  current,
  onClick,
  handle,
}: {
  readonly crew?: readonly PlayTint[];
  readonly face: React.ReactNode;
  readonly name: string;
  readonly chip?: string;
  readonly preview: Preview;
  readonly count: number;
  readonly current: boolean;
  readonly onClick: () => void;
  /** Its channel's drag handle, on the captain's row. */
  readonly handle?: PinHandleProps;
}): React.ReactElement {
  return (
    <button
      type="button"
      {...handle}
      className="play-row"
      // The open row holds its dust fill, as Code's sidebar rows do.
      data-dust=""
      aria-current={current || undefined}
      aria-label={`${name}${chip ? `, ${chip}` : ""}${count > 0 ? `, ${count} unread` : ""}`}
      onClick={onClick}
    >
      <span className="play-av">
        {face}
        {count > 0 && (
          <span className="play-badge" aria-hidden="true">
            {count}
          </span>
        )}
      </span>
      <span className="play-cp">
        <span className="play-hd">
          <b>{name}</b>
          {chip && <span className="play-chip">{chip}</span>}
          {crew.length > 0 && (
            <span className="play-crew" aria-hidden="true">
              {crew.map((t, i) => (
                <i
                  key={i}
                  style={{ background: `var(--play-${t})`, animationDelay: `${i * 0.25}s` }}
                />
              ))}
            </span>
          )}
        </span>
        <span className="play-pv" data-mark={line.mark}>
          {line.mark && <StatusGlyph status={line.mark} size={10} />}
          <span className={line.mark === "run" ? "trunc shimmer-text" : "trunc"}>{line.text}</span>
        </span>
      </span>
    </button>
  );
}

/**
 * A coder under its captain, as a session under its project in Code: one
 * 30px line at the session rows' inset, with a project-sized critter.
 */
function CoderRow({
  face,
  name,
  preview: line,
  count,
  current,
  onClick,
}: {
  readonly face: React.ReactNode;
  readonly name: string;
  readonly preview: Preview;
  readonly count: number;
  readonly current: boolean;
  readonly onClick: () => void;
}): React.ReactElement {
  return (
    <button
      type="button"
      className="play-row play-coder"
      data-dust=""
      data-mark={line.mark}
      aria-current={current || undefined}
      aria-label={`${name}, Coder${count > 0 ? `, ${count} unread` : ""}`}
      title={`${name}\n${line.text}`}
      onClick={onClick}
    >
      <span className="play-av">
        {face}
        {/* Code's project mark: the count is in the row's name. */}
        {count > 0 && <span className="proj-tile-mark" data-status="ask" aria-hidden="true" />}
      </span>
      <span className="play-coder-name trunc">{name}</span>
      <span className="play-pv" data-mark={line.mark}>
        <span className={line.mark === "run" ? "trunc shimmer-text" : "trunc"}>{line.text}</span>
        {line.mark && <StatusGlyph status={line.mark} size={10} />}
      </span>
    </button>
  );
}
