import type { Message } from "@kenkaiiii/gg-ai";
import { processLabel } from "./agent-notifications.js";
import type { BackgroundProcess } from "./process-manager.js";

/**
 * Pre-stop gate for background processes.
 *
 * `ProcessManager` pushes progress and exit checkpoints into the *steering*
 * path, which only lands while the agent is still looping. An agent about to
 * stop never sees them, so a run can claim "done" with a test run still in
 * flight, or with a build that already exited non-zero and was never read.
 *
 * This module is the process-side twin of `SubAgentManager.completionGateMessage`
 * and is deliberately pure so both hosts (AgentSession and the Ink app) wire it
 * identically.
 */

/**
 * Hard bound on gate injections per run. A wedged gate that never lets the turn
 * finish is worse than a premature "done", so after this many nudges the gate
 * goes silent.
 */
export const MAX_PROCESS_GATE_INJECTIONS = 2;

/** The subset of `BackgroundProcess` the gate reasons about. */
export type GateableProcess = Pick<
  BackgroundProcess,
  | "id"
  | "command"
  | "startedAt"
  | "exitCode"
  | "lastReadOffset"
  | "lastReadState"
  | "logSize"
  | "stopRequested"
>;

/**
 * A process blocks completion only when all three hold:
 *
 * 1. it started during the current run — a dev server the user deliberately
 *    left running from an earlier turn must never deadlock the agent;
 * 2. it is unresolved: still running, or exited non-zero;
 * 3. its first output or failed exit is still unread.
 */
export function isUnresolvedProcess(proc: GateableProcess, runStartedAt: number): boolean {
  if (proc.startedAt < runStartedAt) return false;
  if (proc.exitCode === 0 || (proc.exitCode !== null && proc.stopRequested)) return false;
  if (proc.lastReadOffset === 0 && (!proc.lastReadState || proc.logSize > 0)) return true;
  return (
    proc.exitCode !== null &&
    (proc.lastReadState === "running" || proc.lastReadOffset < proc.logSize)
  );
}

/** Unresolved processes in stable start order, so the message is deterministic. */
export function selectUnresolvedProcesses(
  procs: readonly GateableProcess[],
  runStartedAt: number,
): GateableProcess[] {
  return procs
    .filter((proc) => isUnresolvedProcess(proc, runStartedAt))
    .sort((a, b) => a.startedAt - b.startedAt || a.id.localeCompare(b.id));
}

/**
 * The gate text, or undefined when nothing blocks completion. Wording mirrors
 * the child-agent gate so the model reads one contract for both.
 */
export function buildProcessCompletionGateMessage(
  procs: readonly GateableProcess[],
  runStartedAt: number,
): string | undefined {
  const unresolved = selectUnresolvedProcesses(procs, runStartedAt);
  if (unresolved.length === 0) return undefined;

  const running = unresolved.filter((proc) => proc.exitCode === null);
  const failed = unresolved.filter((proc) => proc.exitCode !== null);
  const describe = (proc: GateableProcess): string =>
    `- ${processLabel(proc)}${proc.exitCode === null ? "" : ` — exited with code ${proc.exitCode}`}`;

  return [
    "Background-process completion gate: you cannot finish with unread background work from this run.",
    ...(running.length > 0 ? ["Still running, output never read:", ...running.map(describe)] : []),
    ...(failed.length > 0
      ? ["Exited non-zero, status or output unread:", ...failed.map(describe)]
      : []),
    `Call task_output on each of [${unresolved.map((proc) => `"${proc.id}"`).join(", ")}] and act on what it says.`,
    "If a process is meant to keep running (a dev server, a watcher), call task_stop on it or state plainly that you are leaving it running.",
  ].join("\n");
}

/**
 * Shared pre-finalization hook used by both AgentSession and the Ink host.
 * Returns null once `injected` reaches `MAX_PROCESS_GATE_INJECTIONS`.
 */
export function buildProcessCompletionFollowUp(
  procs: readonly GateableProcess[],
  runStartedAt: number,
  injected: number,
): Message[] | null {
  if (injected >= MAX_PROCESS_GATE_INJECTIONS) return null;
  const message = buildProcessCompletionGateMessage(procs, runStartedAt);
  return message
    ? [
        {
          role: "user",
          content: message,
          provenance: { source: "runtime", kind: "completion_gate", visibility: "hidden" },
        },
      ]
    : null;
}

/**
 * Join the pre-stop gate follow-ups (child agents, background processes) into
 * one follow-up, so a run that trips several gates pays one forced model turn
 * instead of one per gate. Null when no gate fired.
 */
export function mergeCompletionGateFollowUps(
  ...groups: ReadonlyArray<readonly Message[] | null | undefined>
): Message[] | null {
  const merged = groups.flatMap((group) => group ?? []);
  return merged.length > 0 ? merged : null;
}

/** Per-run process-gate counter a host keeps between stop attempts. */
export interface ProcessGateCounter {
  runStartedAt: number;
  injected: number;
}

/**
 * The terminal UI's pre-stop gate: the child-agent follow-up plus the
 * background-process gate, merged into one forced turn. Resets `counter` when
 * a new run started and counts a process-gate injection only when it fires.
 */
export function buildHostCompletionGateFollowUp(
  childFollowUp: readonly Message[] | null,
  procs: readonly GateableProcess[],
  runStartedAt: number,
  counter: ProcessGateCounter,
): Message[] | null {
  if (counter.runStartedAt !== runStartedAt) {
    counter.runStartedAt = runStartedAt;
    counter.injected = 0;
  }
  const processFollowUp = buildProcessCompletionFollowUp(procs, runStartedAt, counter.injected);
  if (processFollowUp) counter.injected += 1;
  return mergeCompletionGateFollowUps(childFollowUp, processFollowUp);
}

/** Gate turns the model may answer in a row without calling a tool. */
export const MAX_IDLE_GATE_TURNS = 2;
/** Gate turns per run however busy, so a wedged gate never runs unattended. */
export const MAX_GATE_TURNS_PER_RUN = 10;

export const LAST_GATE_TURN_NOTICE =
  "This is the last reminder before this run ends on its own. If you can't finish what's above " +
  "now, reply once telling the user plainly what is still pending and why, then stop.";

/** Per-run budget for forced pre-stop turns, kept by a host between stop attempts. */
export interface GateTurnBudget {
  runStartedAt: number;
  turns: number;
  idleTurns: number;
  toolCallsAtLastGate: number;
}

export const newGateTurnBudget = (): GateTurnBudget => ({
  runStartedAt: 0,
  turns: 0,
  idleTurns: 0,
  toolCallsAtLastGate: 0,
});

/**
 * Let a pre-stop follow-up force another turn only while the model acts on them. A model that
 * answers {@link MAX_IDLE_GATE_TURNS} of them in a row without a tool call, or a run that spent
 * {@link MAX_GATE_TURNS_PER_RUN}, ends instead of being forced again (a child that never
 * settles kept a run replying "verified, no further changes" for hours). The last allowed turn
 * asks the model to tell the user what is still pending. `toolCalls` counts the run's tool
 * calls so far.
 */
export function budgetGateTurn(
  followUp: Message[] | null,
  budget: GateTurnBudget,
  runStartedAt: number,
  toolCalls: number,
): Message[] | null {
  if (budget.runStartedAt !== runStartedAt)
    Object.assign(budget, newGateTurnBudget(), { runStartedAt, toolCallsAtLastGate: toolCalls });
  if (toolCalls > budget.toolCallsAtLastGate) budget.idleTurns = 0;
  budget.toolCallsAtLastGate = toolCalls;
  if (!followUp) return null;
  if (budget.idleTurns >= MAX_IDLE_GATE_TURNS || budget.turns >= MAX_GATE_TURNS_PER_RUN)
    return null;
  budget.turns += 1;
  budget.idleTurns += 1;
  if (budget.idleTurns < MAX_IDLE_GATE_TURNS && budget.turns < MAX_GATE_TURNS_PER_RUN)
    return followUp;
  return [
    ...followUp,
    {
      role: "user",
      content: LAST_GATE_TURN_NOTICE,
      provenance: { source: "runtime", kind: "completion_gate", visibility: "hidden" },
    },
  ];
}
