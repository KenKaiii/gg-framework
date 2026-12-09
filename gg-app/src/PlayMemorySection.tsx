import { useCallback, useEffect, useState } from "react";
import {
  deletePlayMemory,
  isPlayMemoryChangeEvent,
  playMemory,
  subscribe,
  type PlayMemory,
  type PlayMemoryKind,
  type PlayMemorySnapshot,
} from "./agent";
import { memoryAge, memoryNeedsCheck } from "./play-memory";
import { SolarIcon } from "./SolarIcon";
import type { SolarIconName } from "./solar-icons";

const reason = (e: unknown): string => (e instanceof Error ? e.message : String(e));

const KIND_ICON: Record<PlayMemoryKind, SolarIconName> = {
  rule: "shield",
  preference: "star",
  decision: "check",
  lesson: "info",
  fact: "pin",
};
const KIND_LABEL: Record<PlayMemoryKind, string> = {
  rule: "Rule",
  preference: "Preference",
  decision: "Decision",
  lesson: "Lesson",
  fact: "Fact",
};

/** One entry as a project row: its kind's icon, the line over its kind and age, a delete key. */
function MemoryRow({
  memory,
  now,
  busy,
  onDelete,
}: {
  readonly memory: PlayMemory;
  readonly now: Date;
  readonly busy: boolean;
  readonly onDelete: () => void;
}): React.ReactElement {
  const check = memoryNeedsCheck(memory, now);
  const kind = KIND_LABEL[memory.kind];
  const sub = memory.expiresAt
    ? `${kind}, until ${memory.expiresAt}`
    : check
      ? `${kind}, ${memoryAge(memory.confirmedAt, now)} old: re-checked before use`
      : `${kind}, ${memoryAge(memory.confirmedAt, now)}`;
  return (
    <li className="pp-row">
      <div className="pp-main">
        <span className="pp-lead" title={`Saved or confirmed ${memory.confirmedAt.slice(0, 10)}`}>
          <SolarIcon name={KIND_ICON[memory.kind]} />
          <span className="pp-text pm-text">
            <b>{memory.text}</b>
            <span data-check={check || undefined}>{sub}</span>
          </span>
        </span>
        <span className="pp-acts">
          <button
            type="button"
            className="pp-icon"
            data-dust=""
            aria-label={`Delete memory: ${memory.text}`}
            title="Delete"
            disabled={busy}
            onClick={onDelete}
          >
            <SolarIcon name="close" size={14} />
          </button>
        </span>
      </div>
    </li>
  );
}

/** Entries per page: fewer on a short window, so the pane never grows into a long scroll. */
function pageSizeNow(): number {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return 10;
  if (window.matchMedia("(min-height: 900px)").matches) return 10;
  return window.matchMedia("(min-height: 720px)").matches ? 7 : 5;
}

function useMemoryPageSize(): number {
  const [size, setSize] = useState(pageSizeNow);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const queries = [
      window.matchMedia("(min-height: 900px)"),
      window.matchMedia("(min-height: 720px)"),
    ];
    const update = (): void => setSize(pageSizeNow());
    for (const q of queries) q.addEventListener("change", update);
    return () => {
      for (const q of queries) q.removeEventListener("change", update);
    };
  }, []);
  return size;
}

function MemoryGroup({
  title,
  label,
  list,
  max,
  empty,
  emptyIcon,
  now,
  deleting,
  onDelete,
}: {
  readonly title: string;
  readonly label: string;
  readonly list: readonly PlayMemory[];
  readonly max: number;
  readonly empty: string;
  readonly emptyIcon: SolarIconName;
  readonly now: Date;
  readonly deleting: string | null;
  readonly onDelete: (id: string) => void;
}): React.ReactElement {
  const size = useMemoryPageSize();
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(list.length / size));
  // A delete or a smaller page size can leave the page past the end: show the last one.
  const at = Math.min(page, pages - 1);
  const shown = list.slice(at * size, at * size + size);
  const from = at * size + 1;
  const to = at * size + shown.length;
  return (
    <div className="pp-block">
      <div className="pm-head">
        <span>{title}</span>
        <span className="pm-count" aria-label={`${list.length} of ${max}`}>
          {list.length}/{max}
        </span>
      </div>
      {list.length === 0 ? (
        <ul className="pp-list" aria-label={label}>
          <li className="pp-row">
            <div className="pp-main">
              <span className="pp-lead">
                <SolarIcon name={emptyIcon} />
                <span className="pp-text">
                  <b>Nothing yet</b>
                  <span>{empty}</span>
                </span>
              </span>
            </div>
          </li>
        </ul>
      ) : (
        <ul className="pp-list" aria-label={label}>
          {shown.map((m) => (
            <MemoryRow
              key={m.id}
              memory={m}
              now={now}
              busy={deleting !== null}
              onDelete={() => onDelete(m.id)}
            />
          ))}
        </ul>
      )}
      {pages > 1 && (
        <div className="pm-pager" role="group" aria-label={`Pages of ${label}`}>
          <span aria-live="polite">
            {from}–{to} of {list.length}
          </span>
          <button
            type="button"
            className="pp-icon"
            data-dust=""
            aria-label="Previous page"
            title="Previous"
            disabled={at === 0}
            onClick={() => setPage(at - 1)}
          >
            <SolarIcon name="back" size={14} />
          </button>
          <button
            type="button"
            className="pp-icon"
            data-dust=""
            aria-label="Next page"
            title="Next"
            disabled={at >= pages - 1}
            onClick={() => setPage(at + 1)}
          >
            <SolarIcon name="chevr" size={14} />
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * A channel captain's memory, the Space pane's Memory tab: what it keeps across sessions,
 * then the facts about the user every captain reads. Each entry can be deleted;
 * the captain hears about it at its next turn.
 */
export function PlayMemorySection({
  channelId,
  channelName,
  leadName,
}: {
  readonly channelId: string;
  readonly channelName: string;
  readonly leadName: string;
}): React.ReactElement {
  const [snapshot, setSnapshot] = useState<PlayMemorySnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);

  const refresh = useCallback(async (): Promise<void> => {
    try {
      const next = await playMemory(channelId);
      setSnapshot(next);
      setError(null);
    } catch (e) {
      setError(reason(e));
    }
  }, [channelId]);

  useEffect(() => {
    setSnapshot(null);
    void refresh();
    return subscribe((event) => {
      if (!isPlayMemoryChangeEvent(event)) return;
      if (event.data.shared || event.data.channelId === channelId) void refresh();
    });
  }, [channelId, refresh]);

  const remove = (id: string): void => {
    setDeleting(id);
    setError(null);
    void deletePlayMemory(channelId, id)
      .then(refresh, (e: unknown) => setError(reason(e)))
      .finally(() => setDeleting(null));
  };

  const now = new Date();
  return (
    <section className="pm-block" aria-label={`#${channelName}'s memory`}>
      {snapshot === null ? (
        error ? null : (
          <p className="play-pane-note" role="status">
            Loading…
          </p>
        )
      ) : (
        <>
          <MemoryGroup
            key={channelId}
            title={`#${channelName}`}
            label={`#${channelName}'s memory`}
            list={snapshot.channel}
            max={snapshot.channelMax}
            empty={`${leadName} keeps your rules, decisions and lessons here as you work.`}
            emptyIcon="shield"
            now={now}
            deleting={deleting}
            onDelete={remove}
          />
          <MemoryGroup
            // ui-design: keep middot-join — the approved plan names this group "About you · all captains"
            title="About you · all captains"
            label="About you, read by every captain"
            list={snapshot.shared}
            max={snapshot.sharedMax}
            empty="Tell a captain your name or time zone and every captain will know it."
            emptyIcon="pin"
            now={now}
            deleting={deleting}
            onDelete={remove}
          />
        </>
      )}
      {error && (
        <p className="play-pane-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
