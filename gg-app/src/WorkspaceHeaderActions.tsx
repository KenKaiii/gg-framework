import type { ProjectTask, WorkspaceMode } from "./agent";
import { Icon } from "./icons";
import { WindowLayoutButton } from "./WindowLayoutButton";
import { describeTally, tallyParts, type GoalRunState, type GoalTally } from "./goal-progress";
import { StatusGlyph, type SessionStatus } from "./StatusGlyph";
import { StudioIcon } from "./studio-icons";
import "./AppPreview.css";
import "./FeatureMap.css";

/** What the Live key shows: the window's preview at a glance. */
export type LiveKeyState = "live" | "starting" | "off" | "stopped" | "none";

const LIVE_KEY: Readonly<Record<LiveKeyState, [label: string, aria: string]>> = {
  live: ["Live", "Live preview, running"],
  starting: ["Starting", "Live preview, starting"],
  off: ["Preview", "Preview, app not running"],
  stopped: ["Stopped", "Live preview, the dev server stopped"],
  none: ["Preview", "Preview, nothing to show in this project"],
};

/** Opens and closes the window's preview panel; its dot pulses green while the app runs. */
export function LiveKey({
  state,
  open,
  onToggle,
}: {
  state: LiveKeyState;
  open: boolean;
  onToggle: () => void;
}): React.ReactElement {
  const [label, aria] = LIVE_KEY[state];
  const action = open ? "Hide the preview" : "Show the preview";
  return (
    <button
      type="button"
      id="live-key"
      className="key key-sm live-key"
      data-pv={state}
      aria-expanded={open}
      aria-controls="app-preview"
      aria-label={`${aria}. ${action}`}
      title={action}
      onClick={onToggle}
    >
      {state === "none" ? (
        <StudioIcon name="panel" size={14} />
      ) : (
        <span className="lk-dot" aria-hidden="true" />
      )}
      <span className="lk-label">{label}</span>
    </button>
  );
}

/** Opens and closes the window's Feature map panel. */
export function MapKey({
  open,
  onToggle,
}: {
  open: boolean;
  onToggle: () => void;
}): React.ReactElement {
  const action = open ? "Hide the feature map" : "Show the feature map";
  return (
    <button
      type="button"
      id="map-key"
      className="key key-sm map-key"
      aria-expanded={open}
      aria-label={`Feature map. ${action}`}
      title={action}
      onClick={onToggle}
    >
      <span className="mk-label">Map</span>
    </button>
  );
}

/** What the goal's play/pause control says, by what the goal is doing. */
const GOAL_STATE_LABEL: Readonly<Record<"running" | "paused" | "stopped", string>> = {
  running: "Pause the goal",
  paused: "Resume the goal",
  stopped: "Not running. Carry the goal on",
};

/**
 * The right end of the one-row title bar: what has to stay visible in every
 * window, however small. In a project that's the ship key (Commit & push…,
 * with the count of uncommitted files in it, or "Clean"); in a started Goal, also one readout
 * of its workers' tasks with its pause key.
 */
export function TitleBarActions({
  workspaceMode,
  isGoal = false,
  goalTally = null,
  goalState = "stopped",
  onGoalPauseChange,
  xpChips,
  running,
  needsGitInit,
  onInitGit,
  shipKey,
  liveKey,
  mapKey,
}: {
  workspaceMode: WorkspaceMode;
  isGoal?: boolean;
  /** A started goal's workers: how many are working, and the tasks done and failed so far. Null before it starts. */
  goalTally?: GoalTally | null;
  goalState?: GoalRunState;
  onGoalPauseChange?: (paused: boolean) => void;
  /** XP gains float up from the title bar for a moment. */
  xpChips: Array<{ id: string; label: string }>;
  running: boolean;
  needsGitInit: boolean;
  onInitGit: () => void;
  /** The ship key (commit, push, PR, pull), shown once the folder is a git repo. */
  shipKey: React.ReactNode;
  /** Code windows: the preview panel's key, left of the ship key, and where its page tools go. */
  liveKey?: React.ComponentProps<typeof LiveKey> & {
    onToolsHost?: (el: HTMLElement | null) => void;
    /** The panel shows, and its head carries the key: none here. */
    inPanel?: boolean;
  };
  /** Code windows: the Feature map panel's key, left of the Live key. */
  mapKey?: React.ComponentProps<typeof MapKey> & {
    /** The panel shows, and its head carries the key: none here. */
    inPanel?: boolean;
  };
}): React.ReactElement {
  const showGit = workspaceMode === "code" || isGoal;
  const { onToolsHost, inPanel = false, ...liveKeyProps } = liveKey ?? {};
  const { inPanel: mapInPanel = false, ...mapKeyProps } = mapKey ?? {};
  return (
    <>
      <div className="rank-xp-chip-layer" aria-hidden="true">
        {xpChips.map((chip) => (
          <span className="rank-xp-chip" key={chip.id}>
            {chip.label}
          </span>
        ))}
      </div>
      {isGoal && goalTally && (
        <GoalReadout tally={goalTally} state={goalState} onPauseChange={onGoalPauseChange} />
      )}
      {mapKey && !isGoal && !mapInPanel && (
        <MapKey {...(mapKeyProps as React.ComponentProps<typeof MapKey>)} />
      )}
      {liveKey && !isGoal && (
        <>
          {!inPanel && <LiveKey {...(liveKeyProps as React.ComponentProps<typeof LiveKey>)} />}
          {/* The open panel's key and tools land here while the title row runs across the window. */}
          <div className="pv-tools-host" ref={onToolsHost} />
        </>
      )}
      {showGit &&
        (needsGitInit && !isGoal ? (
          <button
            type="button"
            className="key key-sm"
            disabled={running}
            title="Initialize Git + create a GitHub repository"
            onClick={onInitGit}
          >
            Initialize Git
          </button>
        ) : (
          shipKey
        ))}
    </>
  );
}

/** The mark in front of the readout: what the goal is doing at a glance. */
function readoutMark(tally: GoalTally, state: GoalRunState): SessionStatus | "paused" {
  if (state === "paused") return "paused";
  if (state === "running") return "run";
  if (tally.failed > 0) return "bad";
  return tally.done > 0 ? "ok" : "idle";
}

/**
 * A started goal's one readout: a mark (turning while it works, a check when
 * its tasks are done), the counts that aren't zero, and its pause key, all in
 * one quiet pill.
 */
function GoalReadout({
  tally,
  state,
  onPauseChange,
}: {
  readonly tally: GoalTally;
  readonly state: GoalRunState;
  readonly onPauseChange?: (paused: boolean) => void;
}): React.ReactElement {
  const { lead, counts } = tallyParts(tally, state);
  const mark = readoutMark(tally, state);
  return (
    <div className="goal-readout" data-state={state}>
      <p className="goal-tally" role="status" aria-label={describeTally(tally, state)}>
        {mark === "paused" ? (
          <span className="g" data-status="paused" aria-hidden="true">
            <span className="g-mark">{"\u2016"}</span>
          </span>
        ) : mark === "idle" ? null : (
          <StatusGlyph status={mark} size={12} />
        )}
        {lead && <span className="goal-tally-lead">{lead}</span>}
        {counts.map(([n, word]) => (
          <span key={word} className="goal-tally-part" data-tone={word}>
            <span className="goal-tally-n">{n}</span> {word}
          </span>
        ))}
      </p>
      {onPauseChange && (
        <button
          type="button"
          className="goal-readout-key"
          aria-pressed={state === "paused"}
          title={GOAL_STATE_LABEL[state]}
          aria-label={GOAL_STATE_LABEL[state]}
          onClick={() => onPauseChange(state === "running")}
        >
          <Icon name={state === "running" ? "pause" : "play"} size={12} />
        </button>
      )}
    </div>
  );
}

/**
 * The deck's ⋯ keypad: every tool that used to sit in the second header row.
 * Plain words, no icons; the label already says what each does.
 */
export function DeckMenu({
  workspaceMode,
  isGoal = false,
  running,
  autopilot,
  autopilotReviewing,
  onAutopilotChange,
  onNewSession,
  onOpenNotes,
  onOpenMemories,
  projectTasks,
  onOpenTasks,
  showChecklist,
  onOpenChecklist,
  onOpenLivePreview,
  livePreviewRunning = false,
  onOpenFeatureMap,
  hasHealth = false,
  onOpenHealth,
  onOpenRadio,
  onOpenGoalSettings,
  onAddFolder,
  onRemoveFolder,
  canExport = false,
  exporting = false,
  onExport,
  onBack,
  backLabel,
}: {
  workspaceMode: WorkspaceMode;
  isGoal?: boolean;
  running: boolean;
  autopilot: boolean;
  autopilotReviewing: boolean;
  onAutopilotChange: (next: boolean) => void;
  onNewSession: () => void;
  onOpenNotes: () => void;
  onOpenMemories: () => void;
  projectTasks: ProjectTask[];
  onOpenTasks: () => void;
  showChecklist: boolean;
  onOpenChecklist: () => void;
  /** Code windows: open the project's running app in the browser, with the chat on it. */
  onOpenLivePreview?: () => void;
  livePreviewRunning?: boolean;
  /** Code windows: open the Feature map panel. */
  onOpenFeatureMap?: () => void;
  /** A Project Health score exists for this project. */
  hasHealth?: boolean;
  onOpenHealth?: () => void;
  onOpenRadio: () => void;
  onOpenGoalSettings?: () => void;
  /** Code and Chat windows: add another folder GG can work in. */
  onAddFolder?: () => void;
  /** Set only once a folder has been added: pick one to drop. */
  onRemoveFolder?: () => void;
  /** The chat has something to save. */
  canExport?: boolean;
  exporting?: boolean;
  onExport?: () => void;
  onBack: () => void;
  backLabel: string;
}): React.ReactElement {
  const pending = projectTasks.filter((t) => t.status !== "done").length;
  const code = workspaceMode === "code" && !isGoal;
  return (
    <>
      {!isGoal && (
        <button
          type="button"
          className="key"
          disabled={running}
          title={
            workspaceMode === "chat"
              ? "Start a new chat"
              : workspaceMode === "motion"
                ? "Start a new video session"
                : "Start a new session for this project"
          }
          onClick={onNewSession}
        >
          {workspaceMode === "chat" ? "New chat" : "New session"}
        </button>
      )}
      {code && (
        <button
          type="button"
          className="key"
          role="switch"
          aria-checked={autopilot}
          disabled={running || autopilotReviewing}
          title="Autopilot: after each run, Ken reviews the work and GG continues if it needs changes"
          onClick={() => onAutopilotChange(!autopilot)}
        >
          Autopilot
          <span className="key-switch" aria-hidden="true" />
        </button>
      )}
      {code && (
        <button
          type="button"
          className="key"
          aria-pressed={showChecklist}
          title="Check this project's health: tests, CI, security, design and more"
          onClick={onOpenChecklist}
        >
          Checklist
        </button>
      )}
      {code && onOpenLivePreview && (
        <button
          type="button"
          className="key"
          title="Open your running app in the browser, with GG Coder's chat on it"
          aria-label={livePreviewRunning ? "Live preview, running" : "Live preview"}
          onClick={onOpenLivePreview}
        >
          Live preview
          {livePreviewRunning && (
            <span className="key-state" aria-hidden="true">
              On
            </span>
          )}
        </button>
      )}
      {code && onOpenFeatureMap && (
        <button
          type="button"
          className="key"
          title="See each feature of this project and what needs fixing in it"
          onClick={onOpenFeatureMap}
        >
          Feature map
        </button>
      )}
      {code && hasHealth && onOpenHealth && (
        <button
          type="button"
          className="key"
          title="Scores for file size, hygiene, safety and debt, with what holds each down"
          onClick={onOpenHealth}
        >
          Project Health
        </button>
      )}
      {onAddFolder && !isGoal && (workspaceMode === "code" || workspaceMode === "chat") && (
        <button
          type="button"
          className="key"
          title="Add another folder GG can work in"
          onClick={onAddFolder}
        >
          Add folder
        </button>
      )}
      {onRemoveFolder && !isGoal && (workspaceMode === "code" || workspaceMode === "chat") && (
        <button
          type="button"
          className="key"
          title="Remove a folder you added"
          onClick={onRemoveFolder}
        >
          Remove folder
        </button>
      )}
      {!isGoal && (
        <button type="button" className="key" title="Your notes" onClick={onOpenNotes}>
          Notes
        </button>
      )}
      {code && (
        <button
          type="button"
          className="key"
          title="View and run this project's tasks"
          onClick={onOpenTasks}
        >
          Tasks
          {pending > 0 && <span className="well">{pending}</span>}
        </button>
      )}
      {workspaceMode === "chat" && !isGoal && (
        <button
          type="button"
          className="key"
          title="View and curate chat memories and Jiwa"
          onClick={onOpenMemories}
        >
          Brain
        </button>
      )}
      {onOpenGoalSettings && (
        <button type="button" className="key" title="Goal settings" onClick={onOpenGoalSettings}>
          Goal settings
        </button>
      )}
      <button type="button" className="key" title="Internet radio" onClick={onOpenRadio}>
        Radio
      </button>
      {onExport && !isGoal && (
        <button
          type="button"
          className="key"
          disabled={!canExport || exporting}
          title="Save this conversation as a Markdown file"
          onClick={onExport}
        >
          {exporting ? "Exporting\u2026" : "Export chat"}
        </button>
      )}
      <WindowLayoutButton label="Arrange" />
      {/* Chats, videos and goals are listed in the sidebar, so only code goes back. */}
      {code && (
        <button type="button" className="key" title={backLabel} onClick={onBack}>
          All sessions
        </button>
      )}
    </>
  );
}
