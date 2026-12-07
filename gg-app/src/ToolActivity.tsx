import { createContext, useContext, useId, useRef, useState } from "react";
import { useAnimatedHeight } from "./animated-height";
import { SolarIcon } from "./SolarIcon";
import { StatusGlyph } from "./StatusGlyph";
import { MessageTime } from "./TimeMarker";
import type { ToolRow, ToolsItem } from "./transcript-item";
import { summarizeTools, toolKind, toolTarget, toolVerb, workedFor } from "./tool-summary";
import "./ToolActivity.css";

/** Output lines a row shows before "Show all N lines". */
export const TOOL_OUTPUT_PREVIEW_LINES = 12;

// A block's open/fold choice, by its first call: survives the row remounting
// (the transcript windows rows in and out) for as long as the window lives.
const openChoices = new Map<string, boolean>();
const OPEN_CHOICES_MAX = 500;
function rememberChoice(key: string, open: boolean): void {
  openChoices.delete(key);
  openChoices.set(key, open);
  if (openChoices.size > OPEN_CHOICES_MAX) openChoices.delete(openChoices.keys().next().value!);
}

/** The chat's newest tool block: only it stays open while its run is live. Unset: every live block. */
export const LatestToolsContext = createContext<number | undefined>(undefined);

/** Pure: the id of the newest tool block in a transcript. */
export function latestToolsId(items: readonly { kind: string; id: number }[]): number | undefined {
  for (let i = items.length - 1; i >= 0; i--) if (items[i]!.kind === "tools") return items[i]!.id;
  return undefined;
}

function Chevron({ open }: { open: boolean }): React.ReactElement {
  return (
    <SolarIcon name="chevr" size={12} className={open ? "tool-chevron is-open" : "tool-chevron"} />
  );
}

/**
 * A run of tool calls inside GG's reply: a header that sums them up, and a
 * tree of rows that each open to the call and its output. Open while the run
 * is live and it's the newest block; folded once a newer one starts or the run
 * ends, unless the user chose otherwise.
 */
export function ToolActivity({
  item,
  onGrow,
  at,
  turnEnd = false,
}: {
  item: ToolsItem;
  onGrow?: () => void;
  /** The turn's time, when this block ends the turn. */
  at?: number;
  /** This block ends its turn: it reads "Worked for …" (otherwise the final reply does). */
  turnEnd?: boolean;
}): React.ReactElement {
  const live = item.endedAt === undefined;
  const key = item.tools[0]?.toolCallId || `block-${item.id}`;
  const [choice, setChoice] = useState<boolean | undefined>(() => openChoices.get(key));
  const latest = useContext(LatestToolsContext);
  const open = choice ?? (live && (latest === undefined || latest === item.id));
  const rootRef = useRef<HTMLDivElement>(null);
  // Only the user's own toggle animates here; rows arriving and the fold at
  // the run's end are transcript changes the chat glide already moves.
  const captureHeight = useAnimatedHeight(rootRef, choice);
  const listId = useId();

  const running = item.tools.some((t) => t.status === "running");
  const summary =
    !live && turnEnd && item.turnMs !== undefined
      ? workedFor(item.turnMs, item.tools)
      : summarizeTools(item.tools);

  const toggle = (): void => {
    captureHeight();
    rememberChoice(key, !open);
    setChoice(!open);
    if (!open) onGrow?.();
  };

  return (
    <div ref={rootRef} className="tool-block" data-live={live || undefined}>
      <button
        type="button"
        className="tool-block-head"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={toggle}
      >
        {live && running ? <StatusGlyph status="run" size={12} /> : <Chevron open={open} />}
        <span className="tool-summary">{summary}</span>
      </button>
      {open && (
        <ul id={listId} className="tool-rows">
          {item.tools.map((row) => (
            <ToolRowView key={row.toolCallId} row={row} live={live} onGrow={onGrow} />
          ))}
        </ul>
      )}
      {at !== undefined && <MessageTime at={at} />}
    </div>
  );
}

function ToolRowView({
  row,
  live,
  onGrow,
}: {
  row: ToolRow;
  live: boolean;
  onGrow?: () => void;
}): React.ReactElement {
  const [open, setOpen] = useState(false);
  const rowRef = useRef<HTMLLIElement>(null);
  const captureHeight = useAnimatedHeight(rowRef, open);
  const outId = useId();
  const target = toolTarget(row.name, row.args);
  const state = row.status === "running" ? "running" : row.isError ? "failed" : "done";
  const toggle = (): void => {
    captureHeight();
    setOpen((was) => !was);
    if (!open) onGrow?.();
  };
  return (
    <li ref={rowRef} className={live ? "tool-row dissolve-in" : "tool-row"} data-state={state}>
      <button
        type="button"
        className="tool-row-head"
        aria-expanded={open}
        aria-controls={open ? outId : undefined}
        onClick={toggle}
      >
        <span className="tool-verb">{toolVerb(row.name)}</span>
        {target && <code className="tool-target">{target}</code>}
        {state === "running" && <StatusGlyph status="run" size={10} label />}
        {state === "failed" && <span className="tool-failed">failed</span>}
      </button>
      {open && <ToolOutput id={outId} row={row} />}
    </li>
  );
}

function ToolOutput({ id, row }: { id: string; row: ToolRow }): React.ReactElement {
  const [all, setAll] = useState(false);
  const call =
    toolKind(row.name) === "command" && typeof row.args.command === "string"
      ? `$ ${row.args.command}`
      : null;
  const result = row.result?.replace(/\s+$/, "") ?? "";
  const lines = result ? result.split("\n") : [];
  const capped = !all && lines.length > TOOL_OUTPUT_PREVIEW_LINES;
  const shown = capped ? lines.slice(0, TOOL_OUTPUT_PREVIEW_LINES).join("\n") : result;
  return (
    <div id={id} className="tool-out">
      {call && <pre className="tool-call">{call}</pre>}
      {row.status === "running" ? (
        <p className="tool-note">Still running…</p>
      ) : result ? (
        <pre className="tool-result">{shown}</pre>
      ) : (
        <p className="tool-note">No output</p>
      )}
      {capped && (
        <button type="button" className="tool-more" onClick={() => setAll(true)}>
          Show all {lines.length} lines
        </button>
      )}
    </div>
  );
}
