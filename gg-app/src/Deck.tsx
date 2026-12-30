import { useEffect, useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import {
  killTask,
  type AgentState,
  type BackgroundTask,
  type HistoryPreview,
  type ModelOption,
} from "./agent";
import type { ActiveSchedule } from "./RunningSchedulesButton";
import { RunningSchedulesButton } from "./RunningSchedulesButton";
import { PanelHead } from "./DeckPanelHead";
import { useDeckEscape } from "./deck-escape";
import { EmbeddedModal } from "./modal-embed";
import { Icon } from "./Icon";
import { ProviderMark } from "./ProviderMark";
import { modelDisplayName, shortModelName } from "./model-name";
import { ModelPanel, type SecondAgent } from "./ModelPanel";
import { viewportScale } from "./motion-geometry";
import { FloatingSurface } from "./FloatingSurface";
import { useAnchoredPopover, useScrollEdges } from "./popover";
import { thinkingLabel } from "./thinking-display";
import { levelPosition, miniField, thinkingKey } from "./reasoning-field";
import { useSubscriptionUsage } from "./TitleUsageMeter";
import { ContextRing, PlanRing } from "./UsageRings";
import { toast } from "./toast";
import { useRadio, type Radio } from "./useRadio";
import { pluralize } from "./workspace-title";
import { formatRunFor, useNow } from "./run-clock";
import { RowsSkeleton } from "./Skeleton";
import { StatusGlyph } from "./StatusGlyph";
import { FileIcon } from "./FileIcon";
import { taskIconFile } from "./task-icon";
import type { FixAllBadge } from "./fix-all";
import { basename } from "./tool-format";

/**
 * What can take the message box's place. One at a time. "bg" is background
 * processes; "todo" is the project's task list; "brain" is chat memory.
 * The model picker, Tools and More float above the live message box.
 */
export type DeckPanelId =
  | "model"
  | "bg"
  | "radio"
  | "more"
  | "switches"
  | "notes"
  | "todo"
  | "brain"
  | "checklist"
  | "goal"
  | "folders"
  | "preview";

/** A tool that used to be a pop-up dialog, now shown in the deck. */
export interface DeckTool {
  title: string;
  meta?: ReactNode;
  body: ReactNode;
  /** A short tool: the panel hugs its content instead of taking the full tool height. */
  fit?: boolean;
}
export type DeckToolId = "notes" | "todo" | "brain" | "checklist" | "goal" | "folders" | "preview";

export interface DeckProps {
  state: AgentState | null;
  hydrated: boolean;
  /** Code windows read out git; chat, motion and goals don't. */
  showGit: boolean;
  panel: DeckPanelId | null;
  onPanelChange: (panel: DeckPanelId | null) => void;
  /** The message box (Composer). Kept mounted, hidden, while a panel is open. */
  composer: ReactNode;
  /** Rows inside the box above the message box (Play's requests); a panel covers them. */
  top?: ReactNode;
  preview?: Partial<NonNullable<HistoryPreview["readout"]>> &
    Partial<Pick<AgentState, "cwd" | "ggWorktreeOf" | "gitBranch" | "gitDirtyFileCount">> & {
      taskCount?: number;
      heldCaption?: Pick<ModelOption, "name" | "provider" | "endpoint">;
    };
  /** The More popover's actions; null leaves the ⋯ key off the rail. */
  menu: ReactNode | null;
  promptSlotRef?: React.Ref<HTMLDivElement>;
  /** The Tools popover's switches (Autopilot, TLDR, Double-check); none leaves the Tools key off the rail. */
  switches?: ReactNode | null;
  running: boolean;
  /** Tokens in the conversation against the model's window; null while the window is unknown. */
  context: { tokens: number; window: number } | null;
  models: readonly ModelOption[];
  modelsFailed: boolean;
  onSelectModel: (modelId: string) => void;
  /** Ken (code) or the critters (Goal); null in chat and motion. */
  second: SecondAgent | null;
  tasks: BackgroundTask[];
  schedules: readonly ActiveSchedule[];
  onStopSchedule: (id: string) => void;
  /** Notes, Tasks and Brain: undefined where the workspace has no such tool. */
  tools: Partial<Record<DeckToolId, DeckTool>>;
  /** The branch key: opens (or closes) the side panel's Git tab. */
  onOpenGit?: () => void;
  /** The Git tab shows. */
  gitOpen?: boolean;
  /** A Fix all run's badge: a footer key, working or not, until dismissed. */
  fixes?: FixAllBadge | null;
  /** The Fixes panel is open. */
  fixesOpen?: boolean;
  onOpenFixes?: () => void;
}

/**
 * The deck: the one block at the bottom of a workspace window. Top to bottom:
 * the field (the message box, or whatever panel replaced it), then a quiet
 * footer of readouts below it. The pickers float from their keys. Opening a
 * tool from More takes the field instead, keeping the draft mounted but hidden.
 *
 * Switching is instant in layout: the deck takes its new height in the same
 * frame, so every row is already where it ends up and only opacity changes.
 * (An eased height pinned to the rail made the panel's top edge travel up
 * ~50px on open: the "slide".)
 */
export function Deck(props: DeckProps): React.ReactElement {
  const { panel, onPanelChange, state } = props;
  const radio = useRadio();
  const deckRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  // Another window may have started or stopped the (app-wide) radio.
  useEffect(() => {
    const refresh = radio.refresh;
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [radio.refresh]);

  useDeckEscape(panel !== null, () => onPanelChange(null));

  // Closing a panel hands focus back to the key that opened it from the
  // keyboard, or else to the message box. A mouse click never focused the key
  // (WebKit), so landing there after Escape would strand focus on a button:
  // the next Escape could no longer stop a run.
  const wasOpen = useRef(false);
  const refreshRadio = radio.refresh;
  useEffect(() => {
    if (panel) {
      wasOpen.current = true;
      if (panel === "radio") refreshRadio();
      return;
    }
    if (!wasOpen.current) return;
    wasOpen.current = false;
    const opener = openerRef.current;
    if (opener?.isConnected) opener.focus({ preventScroll: true });
    else
      deckRef.current
        ?.querySelector<HTMLTextAreaElement>("[data-composer-input]")
        ?.focus({ preventScroll: true });
  }, [panel, refreshRadio]);

  function toggle(id: DeckPanelId, event: React.MouseEvent<HTMLElement>): void {
    // A click from the keyboard (Enter/Space) has no click count.
    openerRef.current = event.detail === 0 ? event.currentTarget : null;
    onPanelChange(panel === id ? null : id);
  }

  const planMode = (state ?? props.preview)?.planMode === true;
  const modelOpen = panel === "model";
  const fieldPanel = modelOpen || panel === "switches" || panel === "more" ? null : panel;
  const {
    anchorRef: modelKeyRef,
    popoverRef: modelPopRef,
    style: modelPopStyle,
    side: modelPopSide,
  } = useAnchoredPopover<HTMLButtonElement, HTMLDivElement>(
    modelOpen,
    () => onPanelChange(null),
    "auto",
    { align: "end" },
  );

  return (
    <div
      ref={deckRef}
      className="deck"
      data-panel={panel ?? undefined}
      data-plan-mode={planMode || undefined}
    >
      {/* The field: the message box, or the panel that took its place. */}
      <div className="deck-box">
        {fieldPanel && (
          <div
            key={fieldPanel}
            className="deck-panel-host"
            data-tool={isTool(fieldPanel) || undefined}
            role="region"
            aria-label={PANEL_NAMES[fieldPanel]}
          >
            <PanelBody {...props} panel={fieldPanel} radio={radio} />
          </div>
        )}
        {/* While a panel has the field, the message box steps aside, but stays
            laid out at its full width, just invisible and inert. Nothing inside
            re-measures, remounts or replays an entrance on the way back (the
            composer strips, the draft's height), so returning is a fade, never
            a jump. */}
        <div
          className="deck-main"
          data-away={fieldPanel !== null || undefined}
          inert={fieldPanel !== null}
        >
          {props.top}
          <div className="deck-compose">{props.composer}</div>
        </div>
      </div>
      <Rail {...props} radio={radio} toggle={toggle} modelKeyRef={modelKeyRef} />
      {createPortal(
        <FloatingSurface>
          {modelOpen && (
            <div
              ref={modelPopRef}
              className="studio pop-panel model-pop"
              data-side={modelPopSide}
              role="dialog"
              aria-label={PANEL_NAMES.model}
              style={modelPopStyle}
            >
              <ModelPanel
                state={props.state}
                models={props.models}
                modelsFailed={props.modelsFailed}
                running={props.running}
                onSelectModel={props.onSelectModel}
                second={props.second}
                onClose={() => onPanelChange(null)}
                compact
              />
            </div>
          )}
        </FloatingSurface>,
        document.body,
      )}
    </div>
  );
}

const PANEL_NAMES: Readonly<Record<DeckPanelId, string>> = {
  model: "Model and thinking",
  bg: "Background tasks",
  radio: "Radio",
  more: "More",
  switches: "Tools",
  notes: "Notes",
  todo: "Tasks",
  brain: "Brain",
  checklist: "Checklist",
  goal: "Goal settings",
  folders: "Added folders",
  preview: "Live preview",
};

function Rail({
  state: live,
  hydrated,
  preview,
  showGit,
  panel,
  onPanelChange,
  context,
  models,
  second,
  tasks,
  schedules,
  onStopSchedule,
  radio,
  toggle,
  modelKeyRef,
  promptSlotRef,
  menu,
  switches = null,
  fixes,
  fixesOpen = false,
  onOpenFixes,
  onOpenGit,
  gitOpen = false,
}: DeckProps & {
  radio: Radio;
  toggle: (id: DeckPanelId, event: React.MouseEvent<HTMLElement>) => void;
  modelKeyRef: RefObject<HTMLButtonElement | null>;
}): React.ReactElement {
  const key = (id: DeckPanelId) => ({
    "aria-expanded": panel === id,
    onClick: (event: React.MouseEvent<HTMLElement>) => toggle(id, event),
  });
  // One anchor lets the other key switch lists without an outside press closing the surface.
  const menuOpen = panel === "switches" || panel === "more";
  const { anchorRef, popoverRef, style, side } = useAnchoredPopover<HTMLDivElement, HTMLDivElement>(
    menuOpen,
    () => onPanelChange(null),
    "auto",
  );
  const list = useRef<HTMLDivElement>(null);
  const onScroll = useScrollEdges(list, menuOpen);
  useLayoutEffect(() => {
    // The first measurement hides the popover; focus only once it is positioned.
    if (!menuOpen || style.visibility !== "visible") return;
    const first = list.current?.querySelector<HTMLElement>("button:enabled, select:enabled");
    (first ?? list.current)?.focus({ preventScroll: true });
  }, [menuOpen, panel, style.visibility]);
  const state = live ?? preview;
  const branch = state?.gitBranch ?? null;
  const folder = state?.ggWorktreeOf ?? state?.cwd;
  const project = folder ? basename(folder) : null;
  const dirty = state?.gitDirtyFileCount ?? 0;
  const runningTasks =
    !live && preview?.taskCount != null
      ? preview.taskCount
      : tasks.filter((t) => t.exitCode === null).length;
  const levels = state?.supportedThinkingLevels ?? [];
  const currentModel = models.find((model) => model.id === state?.model);
  const modelName =
    currentModel?.name ??
    (preview?.model === state?.model ? preview?.modelName : undefined) ??
    state?.model ??
    "Model";
  // A model that spends real money (Claude fast mode) says so on the rail, not
  // just in the picker, for as long as it's active.
  const modelBilling = currentModel?.billing;
  const paid = modelBilling?.paid === true;
  const usage = useSubscriptionUsage(state?.provider ?? "");
  // Reserve the meters’ space without carrying their values or the previous model’s controls.
  const keyRoom = useRef<{ width: number; after: number } | null>(null);
  const missingModel = !hydrated && !state?.model;
  const caption = missingModel ? preview?.heldCaption : undefined;
  const hasContext = context !== null;
  const level = state?.thinkingLevel;
  useLayoutEffect(() => {
    const button = modelKeyRef.current;
    if (!button) return;
    if (missingModel) {
      const room = keyRoom.current;
      if (!room) return;
      button.style.width = `${room.width}px`;
      button.style.marginInlineEnd = `${room.after}px`;
      return () => {
        button.style.removeProperty("width");
        button.style.removeProperty("margin-inline-end");
      };
    }
    const rect = button.getBoundingClientRect();
    if (!rect.width) return;
    const scale = viewportScale(button, rect);
    const end = button.parentElement?.lastElementChild?.getBoundingClientRect().right ?? rect.right;
    keyRoom.current = { width: rect.width / scale, after: Math.max(0, end - rect.right) / scale };
  }, [modelKeyRef, missingModel, modelName, paid, level, hasContext, usage.snapshot]);

  return (
    <div className="deck-rail" aria-label="Readouts" inert={!hydrated}>
      {showGit && branch && onOpenGit && (
        <button
          type="button"
          className="key rail-key branch-key"
          title={`${project ? `${project} › ` : ""}${branch}${state?.ggWorktreeOf ? " (Worktree)" : ""}\n${dirty ? pluralize(dirty, "uncommitted file", "uncommitted files") : "No uncommitted changes"}`}
          data-tip="split"
          aria-label={`${project ? `Project ${project}, ` : ""}branch ${branch}${state?.ggWorktreeOf ? ", worktree" : ""}${dirty ? `, ${dirty} uncommitted` : ", clean"}. Git`}
          aria-expanded={gitOpen}
          aria-controls={gitOpen ? "git-pane" : undefined}
          onClick={onOpenGit}
        >
          {project && (
            <>
              <span className="rail-label crumb-project">{project}</span>
              <span className="crumb-sep" aria-hidden="true">
                ›
              </span>
            </>
          )}
          <span className="rail-label crumb-branch">{branch}</span>
        </button>
      )}
      {state?.planMode === true && (
        <span className="deck-flag" title="Plan mode: GG reads and plans, and edits nothing">
          Plan mode
        </span>
      )}
      {runningTasks > 0 && (
        <button
          type="button"
          className="key rail-key"
          title={pluralize(runningTasks, "background task running", "background tasks running")}
          aria-label={pluralize(
            runningTasks,
            "background task running",
            "background tasks running",
          )}
          {...key("bg")}
        >
          <Icon name="tasks" size={16} />
          <span className="well">{runningTasks}</span>
        </button>
      )}
      {schedules.length > 0 && (
        <RunningSchedulesButton schedules={schedules} onStop={onStopSchedule} />
      )}
      {radio.current !== null && (
        <button
          type="button"
          className="key rail-key onair-key"
          title={`Radio: ${radio.stations.find((s) => s.id === radio.current)?.name ?? "playing"}`}
          aria-label="Radio playing. Open the player"
          {...key("radio")}
        >
          <span className="eq" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <span className="rail-label">On air</span>
        </button>
      )}
      {fixes && <FixesKey badge={fixes} open={fixesOpen} onOpen={onOpenFixes} />}
      {(switches !== null || menu !== null) && (
        <div className="rail-menus" ref={anchorRef}>
          {switches !== null && (
            <button
              type="button"
              className="key rail-key tools-key"
              aria-haspopup="dialog"
              title="Tools: Autopilot, TLDR and Double-check"
              {...key("switches")}
            >
              <span className="rail-label">Tools</span>
            </button>
          )}
          {menu !== null && (
            <button
              type="button"
              className="key rail-key more-key"
              aria-haspopup="dialog"
              title="More: notes, tasks, radio and more"
              aria-label="More"
              {...key("more")}
            >
              <Icon name="more" size={16} />
            </button>
          )}
        </div>
      )}
      {createPortal(
        <FloatingSurface>
          {menuOpen && (
            <div
              ref={popoverRef}
              className="studio pop-panel tools-pop"
              data-side={side}
              role="dialog"
              aria-label={PANEL_NAMES[panel]}
              style={style}
            >
              <header className="pop-head">
                <h2 className="pop-title">{PANEL_NAMES[panel]}</h2>
              </header>
              <div
                key={panel}
                ref={list}
                className="tools-list pop-scroll"
                tabIndex={-1}
                onScroll={onScroll}
              >
                {panel === "switches" ? switches : menu}
              </div>
            </div>
          )}
        </FloatingSurface>,
        document.body,
      )}
      <span className="deck-spacer" />
      {promptSlotRef && <div className="prompt-slot" ref={promptSlotRef} />}
      <button
        ref={modelKeyRef}
        type="button"
        className="key rail-key model-key"
        aria-haspopup="dialog"
        title={[
          modelName,
          levels.length ? `Thinking ${thinkingLabel(state?.thinkingLevel).toLowerCase()}` : "",
          modelBilling?.detail ?? "",
          second
            ? `${second.name}: ${second.following ? `follows ${second.followLabel}` : modelDisplayName(models, second.model)}`
            : "",
        ]
          .filter(Boolean)
          .join("\n")}
        data-tip="split"
        aria-label={
          state?.model
            ? `Model ${modelName}${levels.length ? `, thinking ${thinkingLabel(state?.thinkingLevel)}` : ""}${paid ? `, ${modelBilling?.label}` : ""}. Change`
            : "Model"
        }
        data-paid={paid || undefined}
        data-think={levels.length > 0 ? thinkingKey(state?.thinkingLevel) : undefined}
        {...key("model")}
      >
        <ProviderMark
          provider={caption?.provider ?? currentModel?.provider ?? state?.provider ?? ""}
          endpoint={caption?.endpoint ?? currentModel?.endpoint}
        />
        <span className="well trunc">{shortModelName(caption?.name ?? modelName)}</span>
        {levels.length > 0 && (
          <>
            <span className="model-gauge" aria-hidden="true">
              {miniField(levelPosition(levels, state?.thinkingLevel))}
            </span>
            <span className="rail-label model-effort" aria-hidden="true">
              {thinkingLabel(state?.thinkingLevel)}
            </span>
          </>
        )}
        {paid && (
          <span className="rail-label model-cost" aria-hidden="true">
            paid
          </span>
        )}
      </button>
      {state?.provider && (
        <>
          <PlanRing snapshot={usage.snapshot} now={usage.now} />
          {context && <ContextRing tokens={context.tokens} window={context.window} />}
        </>
      )}
    </div>
  );
}

/** Fix all's progress as a footer key; it opens the Fixes panel. */
function FixesKey({
  badge,
  open,
  onOpen,
}: {
  badge: FixAllBadge;
  open: boolean;
  onOpen?: () => void;
}): React.ReactElement {
  const spoken = [
    "Fixes",
    badge.text,
    badge.setAside > 0 && !badge.finished ? `${badge.setAside} set aside` : null,
    badge.word,
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <button
      type="button"
      className="key rail-key fixes-key dissolve-in"
      data-tone={badge.tone}
      title={badge.title}
      aria-label={`${spoken}. Show details`}
      aria-haspopup="dialog"
      aria-expanded={open}
      onClick={onOpen}
    >
      <span className="fixes-word">Fixes</span>
      {badge.status === "done" && <StatusGlyph status="ok" size={12} />}
      {badge.progress !== null && (
        <span
          className="plan-steps-bar"
          aria-hidden="true"
          style={{ "--p": Math.round(badge.progress * 100) } as React.CSSProperties}
        />
      )}
      {badge.text && <span className="well">{badge.text}</span>}
      {badge.setAside > 0 && !badge.finished && (
        <span className="fixes-note">{badge.setAside} set aside</span>
      )}
      {badge.word && <span className="fixes-note">{badge.word}</span>}
    </button>
  );
}

function PanelBody(
  props: DeckProps & { panel: DeckPanelId; radio: Radio },
): React.ReactElement | null {
  const close = (): void => props.onPanelChange(null);
  switch (props.panel) {
    case "model":
    case "more":
    case "switches":
      // Floats from its key instead (see Deck).
      return null;
    case "bg":
      return <TasksPanel tasks={props.tasks} onEmpty={close} onClose={close} />;
    case "radio":
      return <RadioPanel radio={props.radio} onClose={close} />;
    case "notes":
    case "todo":
    case "brain":
    case "checklist":
    case "goal":
    case "folders":
    case "preview": {
      const tool = props.tools[props.panel];
      return tool ? <ToolPanel tool={tool} onClose={close} /> : null;
    }
  }
}

function isTool(panel: DeckPanelId): panel is DeckToolId {
  return (
    panel === "notes" ||
    panel === "todo" ||
    panel === "brain" ||
    panel === "checklist" ||
    panel === "goal" ||
    panel === "folders" ||
    panel === "preview"
  );
}

/**
 * Notes, Tasks, Brain or the Checklist, in the message box's place. The
 * tool's own `<Modal>` renders as a plain section here (see modal-embed).
 * A tool with a text field (Notes) takes focus there so typing starts at
 * once; any other takes it on the panel itself, so a click never leaves a
 * focus ring on its first button.
 */
function ToolPanel({ tool, onClose }: { tool: DeckTool; onClose: () => void }): React.ReactElement {
  const bodyRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const body = bodyRef.current;
    const field = body?.querySelector<HTMLElement>(
      "textarea, input[type='text'], input:not([type])",
    );
    (field ?? body)?.focus({ preventScroll: true });
  }, []);
  return (
    <div className="deck-panel tool-panel">
      <PanelHead title={tool.title} meta={tool.meta} onClose={onClose} />
      <div ref={bodyRef} className={tool.fit ? "tool-body fit" : "tool-body"} tabIndex={-1}>
        <EmbeddedModal>{tool.body}</EmbeddedModal>
      </div>
    </div>
  );
}

// Tasks stopped from the panel: they exit non-zero, but they didn't fail.
const stoppedByUser = new Set<string>();
const TASK_MARK = { running: "run", finished: "ok", stopped: "stop", failed: "bad" } as const;

function TasksPanel({
  tasks,
  onEmpty,
  onClose,
}: {
  tasks: BackgroundTask[];
  onEmpty: () => void;
  onClose: () => void;
}): React.ReactElement {
  // What is still going leads; what ended sits quietly under it.
  const running = tasks.filter((t) => t.exitCode === null);
  const ended = tasks.filter((t) => t.exitCode !== null);
  const wasStopped = (t: BackgroundTask): boolean => t.exitCode !== 0 && stoppedByUser.has(t.id);
  const stopped = ended.filter(wasStopped).length;
  const failed = ended.filter((t) => t.exitCode !== 0).length - stopped;
  const finished = ended.length - failed - stopped;
  // Nothing to list, or a Stop here just ended the last one going: back to the
  // message box. One that ends by itself leaves its result on show.
  const stopping = useRef(new Set<string>());
  useEffect(() => {
    let landed = false;
    for (const id of [...stopping.current]) {
      if (tasks.some((t) => t.id === id && t.exitCode === null)) continue;
      stopping.current.delete(id);
      landed = true;
    }
    if (tasks.length === 0 || (landed && tasks.every((t) => t.exitCode !== null))) onEmpty();
  }, [tasks, onEmpty]);
  const stop = (task: BackgroundTask): void => {
    stopping.current.add(task.id);
    stoppedByUser.add(task.id);
    void killTask(task.id).then((res) => {
      if (res.ok) return;
      stopping.current.delete(task.id);
      stoppedByUser.delete(task.id);
      toast(`Couldn't stop the task: ${res.error}`, "error");
    });
  };
  const now = useNow(running.length > 0);
  return (
    <div className="deck-panel">
      <PanelHead
        title="Background tasks"
        meta={[
          `${running.length} running`,
          finished > 0 ? `${finished} finished` : "",
          stopped > 0 ? `${stopped} stopped` : "",
          failed > 0 ? `${failed} failed` : "",
        ]
          .filter(Boolean)
          .join(" \u00b7 ")}
        actions={
          running.length > 1 ? (
            <button type="button" className="key key-sm" onClick={() => running.forEach(stop)}>
              Stop all
            </button>
          ) : undefined
        }
        onClose={onClose}
      />
      <ul className="deck-list deck-rows bg-tasks">
        {[...running, ...ended].map((task) => {
          const state =
            task.exitCode === null
              ? "running"
              : task.exitCode === 0
                ? "finished"
                : wasStopped(task)
                  ? "stopped"
                  : "failed";
          const live = state === "running";
          const first = task.command.split("\n")[0] ?? task.command;
          const file = taskIconFile(task.command);
          return (
            <li key={task.id} className="deck-row" data-state={state}>
              <span className="row-icon" aria-hidden="true">
                {file ? <FileIcon name={file} /> : <Icon name="term" size={14} />}
              </span>
              <span className="row-main" title={task.command}>
                {first}
              </span>
              <span className={`row-end${state === "failed" ? " bad" : ""}`}>
                <StatusGlyph status={TASK_MARK[state]} size={12} />
                {live
                  ? formatRunFor(now - task.startedAt)
                  : state === "finished"
                    ? "Finished"
                    : state === "stopped"
                      ? "Stopped"
                      : `Exit ${task.exitCode}`}
              </span>
              {live ? (
                <button
                  type="button"
                  className="key key-sm"
                  aria-label={`Stop ${first}`}
                  onClick={() => stop(task)}
                >
                  Stop
                </button>
              ) : (
                <span />
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function RadioPanel({ radio, onClose }: { radio: Radio; onClose: () => void }): React.ReactElement {
  const { stations, selected, current, volume, busy, error } = radio;
  const point = stations.find((s) => s.id === (current ?? selected));
  const at = stations.findIndex((s) => s.id === (current ?? selected));
  const step = (delta: number): void => {
    if (stations.length === 0) return;
    const next = stations[(Math.max(0, at) + delta + stations.length) % stations.length];
    if (next) radio.changeStation(next.id);
  };
  return (
    <div className="deck-panel">
      <PanelHead title="Radio" meta={current !== null ? "Playing" : undefined} onClose={onClose} />
      <div className="deck-list radio-list" role="listbox" aria-label="Stations">
        {stations.length === 0 && <RowsSkeleton rows={6} label="Loading stations…" />}
        {stations.map((station) => (
          <div
            key={station.id}
            className="deck-option"
            role="option"
            tabIndex={-1}
            aria-selected={station.id === selected}
            data-current={station.id === current || undefined}
            onClick={() => radio.changeStation(station.id)}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                radio.changeStation(station.id);
              }
            }}
          >
            <span className="opt-name">{station.name}</span>
            <span className="opt-sub">{station.description}</span>
          </div>
        ))}
      </div>
      <div className="deck-prow player">
        <button
          type="button"
          className="key key-icon primary"
          disabled={busy || !selected}
          aria-label={current === null ? "Play" : "Pause"}
          onClick={radio.togglePlayback}
        >
          <Icon name={current === null ? "play" : "pause"} />
        </button>
        <div className="now">
          <b className="trunc">{point?.name ?? "Radio"}</b>
          <span className="trunc">{current === null ? "Paused" : (point?.description ?? "")}</span>
        </div>
        <button
          type="button"
          className="key key-icon"
          aria-label="Previous station"
          onClick={() => step(-1)}
        >
          <Icon name="prev" />
        </button>
        <button
          type="button"
          className="key key-icon"
          aria-label="Next station"
          onClick={() => step(1)}
        >
          <Icon name="next" />
        </button>
        <label className="vol">
          <Icon name={volume === 0 ? "mute" : "sound"} />
          <input
            type="range"
            min={0}
            max={100}
            value={volume}
            aria-label="Radio volume"
            style={{ "--v": `${volume}%` } as React.CSSProperties}
            onChange={(event) => radio.updateVolume(Number(event.target.value))}
            onPointerUp={radio.saveVolume}
            onPointerCancel={radio.saveVolume}
            onKeyUp={radio.saveVolume}
            onBlur={radio.saveVolume}
          />
          <span className="vol-v">{volume}%</span>
        </label>
      </div>
      {error && (
        <p className="deck-note" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
