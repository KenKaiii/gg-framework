import { useId } from "react";
import type { ProjectTask, WorkspaceMode } from "./agent";
import { PopCritter, critterById } from "./PopCritter";
import { WindowLayoutButton } from "./WindowLayoutButton";
import { describeTally, tallyParts, type GoalRunState, type GoalTally } from "./goal-progress";
import { StatusGlyph, type SessionStatus } from "./StatusGlyph";
import { Icon } from "./Icon";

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

/** What the goal's play/pause control says, by what the goal is doing. */
const GOAL_STATE_LABEL: Readonly<Record<"running" | "paused" | "stopped", string>> = {
  running: "Pause the goal",
  paused: "Resume the goal",
  stopped: "Not running. Carry the goal on",
};

/**
 * The window's actions when the panel is open or closed, plus a running goal's readout.
 */
export function TitleBarActions({
  branch,
  onBranches,
  workspaceMode,
  isGoal = false,
  goalTally = null,
  goalState = "stopped",
  onGoalPauseChange,
  running,
  needsGitInit,
  onInitGit,
  shipKey,
  onShowPanel,
}: {
  branch?: string | null;
  onBranches?: () => void;
  onShowPanel?: () => void;
  workspaceMode: WorkspaceMode;
  isGoal?: boolean;
  /** A started goal's workers: how many are working, and the tasks done and failed so far. Null before it starts. */
  goalTally?: GoalTally | null;
  goalState?: GoalRunState;
  onGoalPauseChange?: (paused: boolean) => void;
  running: boolean;
  needsGitInit: boolean;
  onInitGit: () => void;
  /** The ship key (commit, push, PR, pull), shown once the folder is a git repo. */
  shipKey: React.ReactElement | null;
}): React.ReactElement | null {
  const showGit = workspaceMode === "code" || isGoal;
  const gitKey =
    needsGitInit && !isGoal ? (
      <button
        type="button"
        className="key key-sm git-ship primary"
        disabled={running}
        title="Initialize Git + create a GitHub repository"
        onClick={onInitGit}
      >
        <span className="lb">Initialize Git</span>
      </button>
    ) : (
      shipKey
    );
  return (
    <>
      {isGoal && goalTally && (
        <GoalReadout tally={goalTally} state={goalState} onPauseChange={onGoalPauseChange} />
      )}
      {showGit && branch && onBranches && (
        <button
          type="button"
          id="branch-key"
          className="key key-sm head-branch"
          onClick={onBranches}
          title={`Branches: ${branch}`}
          aria-label={`Branches: ${branch}`}
        >
          <Icon name="branch" size={13} />
          <span className="trunc">{branch}</span>
        </button>
      )}
      {showGit && gitKey}
      {workspaceMode === "code" && !isGoal && onShowPanel && (
        <div className="head-keys">
          <button
            type="button"
            id="side-panel-key"
            className="ghost"
            aria-label="Show side panel"
            title="Show side panel"
            onClick={onShowPanel}
          >
            <Icon name="panel" />
          </button>
        </div>
      )}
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
          data-dust=""
          aria-pressed={state === "paused"}
          title={GOAL_STATE_LABEL[state]}
          aria-label={GOAL_STATE_LABEL[state]}
          onClick={() => onPauseChange(state === "running")}
        >
          <Icon name={state === "running" ? "pause" : "play"} />
        </button>
      )}
    </div>
  );
}

/** One of GG's own tools: its critter, what it does and its switch. */
function ToolSwitch({
  critter,
  name,
  detail,
  title,
  on,
  disabled = false,
  onChange,
}: {
  /** A critter id: each tool keeps its own. */
  critter: string;
  name: string;
  detail: string;
  title: string;
  on: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}): React.ReactElement {
  const id = useId();
  return (
    <button
      type="button"
      className="pop-item tool-switch"
      role="switch"
      aria-checked={on}
      aria-labelledby={`${id}-name`}
      aria-describedby={`${id}-detail`}
      disabled={disabled}
      title={title}
      onClick={() => onChange(!on)}
    >
      {/* Up and about while its tool is on; resting, dimmed, while it is off. */}
      <PopCritter critter={critterById(critter)} pose={on ? "busy" : "waiting"} size={22} />
      <span className="pop-item-text">
        <span id={`${id}-name`} className="pop-item-main">
          {name}
        </span>
        <span id={`${id}-detail`} className="pop-item-meta">
          {detail}
        </span>
      </span>
      <span className="key-switch" aria-hidden="true" />
    </button>
  );
}

/** The deck's Tools popover: GG's own switches, in a Code window. */
export function DeckSwitches({
  running,
  autopilot,
  autopilotReviewing,
  onAutopilotChange,
  tldr,
  onTldrChange,
  doubleCheck,
  onDoubleCheckChange,
}: {
  running: boolean;
  autopilot: boolean;
  autopilotReviewing: boolean;
  onAutopilotChange: (next: boolean) => void;
  /** TLDR mode: app-wide, so every Code window's switch follows it. */
  tldr: boolean;
  onTldrChange: (next: boolean) => void;
  /** Double-check: app-wide too; it never reaches the agent until it sends. */
  doubleCheck: boolean;
  onDoubleCheckChange: (next: boolean) => void;
}): React.ReactElement {
  return (
    <>
      <ToolSwitch
        critter="robot"
        name="Autopilot"
        detail="Ken reviews the work after each run"
        title="Autopilot: after each run, Ken reviews the work and GG continues if it needs changes"
        on={autopilot}
        disabled={running || autopilotReviewing}
        onChange={onAutopilotChange}
      />
      <ToolSwitch
        critter="fox"
        name="TLDR"
        detail="Replies say only what you need to know"
        title="TLDR: GG's replies say only what you need to know, in every Code session"
        on={tldr}
        disabled={running}
        onChange={onTldrChange}
      />
      <ToolSwitch
        critter="owl"
        name="Double-check"
        detail="Enter checks the work against your goal"
        title="Double-check: press Enter in an empty message box to check whether the work meets every request and fits your overall goal"
        on={doubleCheck}
        onChange={onDoubleCheckChange}
      />
    </>
  );
}

function MoreAction({
  icon,
  children,
  status,
  detail,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  icon: React.ComponentProps<typeof Icon>["name"];
  children: string;
  detail: string;
  status?: React.ReactNode;
}): React.ReactElement {
  const id = useId();
  return (
    <button
      type="button"
      className="pop-item more-action"
      aria-label={children}
      aria-describedby={id}
      {...props}
    >
      <Icon name={icon} />
      <span className="pop-item-text">
        <span className="pop-item-main">{children}</span>
        <span className="pop-item-meta" id={id}>
          {detail}
        </span>
      </span>
      {status}
    </button>
  );
}

export function DeckMenu({
  workspaceMode,
  isGoal = false,
  onOpenNotes,
  onOpenMemories,
  projectTasks,
  onOpenTasks,
  showChecklist,
  onOpenChecklist,
  onOpenLivePreview,
  livePreviewRunning = false,
  onOpenRadio,
  onOpenGoalSettings,
  onAddFolder,
  onRemoveFolder,
  canExport = false,
  exporting = false,
  onExport,
}: {
  workspaceMode: WorkspaceMode;
  isGoal?: boolean;
  onOpenNotes: () => void;
  onOpenMemories: () => void;
  projectTasks: ProjectTask[];
  onOpenTasks: () => void;
  showChecklist: boolean;
  onOpenChecklist: () => void;
  /** Code windows: open the project's running app in the browser, with the chat on it. */
  onOpenLivePreview?: () => void;
  livePreviewRunning?: boolean;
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
}): React.ReactElement {
  const pending = projectTasks.filter((t) => t.status !== "done").length;
  const code = workspaceMode === "code" && !isGoal;
  const folders = (
    <>
      {onAddFolder && (
        <MoreAction icon="folder" detail="Let GG work in another folder" onClick={onAddFolder}>
          Add folder
        </MoreAction>
      )}
      {onRemoveFolder && (
        <MoreAction icon="unlink" detail="Stop sharing an added folder" onClick={onRemoveFolder}>
          Remove folder
        </MoreAction>
      )}
    </>
  );
  const conversation = (
    <>
      <MoreAction icon="pen" detail="Keep private notes as you work" onClick={onOpenNotes}>
        Notes
      </MoreAction>
      {onExport && (
        <MoreAction
          icon="download"
          disabled={!canExport || exporting}
          detail="Save this chat as Markdown"
          onClick={onExport}
        >
          {exporting ? "Exporting\u2026" : "Export chat"}
        </MoreAction>
      )}
    </>
  );
  const utilities = (
    <>
      <MoreAction icon="sound" detail="Listen to internet stations" onClick={onOpenRadio}>
        Radio
      </MoreAction>
      <WindowLayoutButton label="Arrange" />
    </>
  );
  if (isGoal || workspaceMode === "motion") {
    return (
      <>
        {onOpenGoalSettings && (
          <MoreAction
            icon="goal"
            detail="Edit instructions and attached files"
            onClick={onOpenGoalSettings}
          >
            Goal settings
          </MoreAction>
        )}
        {!isGoal && conversation}
        {utilities}
      </>
    );
  }
  return (
    <div className="more-columns">
      <div className="more-group">
        <h3>{code ? "Project" : "Chat"}</h3>
        {code ? (
          <>
            <MoreAction
              icon="tasks"
              aria-label={pending > 0 ? `Tasks, ${pending} pending` : "Tasks"}
              detail="View and run project tasks"
              onClick={onOpenTasks}
              status={pending > 0 && <span className="well">{pending}</span>}
            >
              Tasks
            </MoreAction>
            <MoreAction
              icon="checked"
              aria-pressed={showChecklist}
              detail="Check tests, CI, security and design"
              onClick={onOpenChecklist}
            >
              Checklist
            </MoreAction>
            {onOpenLivePreview && (
              <MoreAction
                icon="globe"
                detail="Open your app with GG’s chat"
                aria-label={livePreviewRunning ? "Live preview, running" : "Live preview"}
                onClick={onOpenLivePreview}
                status={
                  livePreviewRunning && (
                    <span className="key-state" aria-hidden="true">
                      On
                    </span>
                  )
                }
              >
                Live preview
              </MoreAction>
            )}
            {folders}
          </>
        ) : (
          <>
            <MoreAction
              icon="chat-dots"
              detail="Manage chat memories and Jiwa"
              onClick={onOpenMemories}
            >
              Brain
            </MoreAction>
            {conversation}
          </>
        )}
      </div>
      <div className="more-group">
        <h3>{code ? "Session" : "Workspace"}</h3>
        {code ? conversation : folders}
        {utilities}
      </div>
    </div>
  );
}
