import { useCallback, useRef, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import {
  cancelShellCommand,
  getShellTrust,
  runShellCommand,
  setShellTrust,
  type HistoryEntry,
  type SidecarEvent,
} from "./agent";
import type { LiveTextStore } from "./live-text";
import type { Item, ShellItem } from "./transcript-item";

/**
 * Commands the user runs from the input with a leading `!` (`!git status`).
 *
 * Each one is a transcript row that never starts an agent turn. The command
 * runs only after the user approves it in that row, unless they chose "Always
 * allow in this project". Output streams into the row through the live-text
 * store and, once finished, reaches the agent with the user's next message.
 */
export type ShellChoice = "once" | "always" | "cancel";

export interface ShellActions {
  confirm: (itemId: number, choice: ShellChoice) => void;
  stop: (itemId: number) => void;
}

export interface ShellRuns extends ShellActions {
  shellTrusted: boolean;
  detachShellRuns: () => void;
  /** Follow the commands a restored transcript shows as still running. */
  adoptShellRuns: (items: readonly Item[]) => void;
  /** Re-read this project's trust setting (window opened or project switched). */
  refreshShellTrust: () => Promise<void>;
  /** Stop running the user's commands without asking in this project. */
  revokeShellTrust: () => Promise<void>;
  submitShell: (command: string, cwd: string) => void;
  /** The user sent a message: finished output now went to the agent with it. */
  markShellShared: () => void;
  handleShellEvent: (e: SidecarEvent) => boolean;
}

/** The command typed after `!`, or null when the input isn't a command. */
export function shellCommandFromInput(input: string): string | null {
  if (!input.startsWith("!")) return null;
  return input.slice(1).trim();
}

export function newShellRunId(): string {
  return `sh-${crypto.randomUUID()}`;
}

/** Finished rows now read "Shared with GG". Same array when nothing changes. */
export function withShellShared(items: Item[]): Item[] {
  if (!items.some((it) => it.kind === "shell" && it.status === "done" && !it.shared)) return items;
  return items.map((it) =>
    it.kind === "shell" && it.status === "done" && !it.shared ? { ...it, shared: true } : it,
  );
}

/** A saved command row, as a reopened window shows it. */
export function shellItemFromHistory(
  shell: NonNullable<HistoryEntry["shell"]>,
  id: number,
  pendingRunIds: readonly string[],
): ShellItem {
  const { runId, command, cwd, output, running } = shell;
  if (running)
    return {
      kind: "shell",
      id,
      runId,
      command,
      cwd,
      output,
      status: "running",
      restored: true,
      ...running,
    };
  return {
    kind: "shell",
    id,
    runId,
    command,
    cwd,
    status: "done",
    output,
    exitCode: shell.exitCode,
    durationMs: shell.durationMs,
    cancelled: shell.cancelled,
    truncated: shell.truncated,
    restored: true,
    ...(shell.error ? { error: shell.error } : {}),
    shared: !pendingRunIds.includes(runId),
  };
}

/** What the stream said about a run, kept to complete a row restored from an older read. */
interface ReceivedRun {
  /** Output up to here was in the restored row already. */
  from: number;
  chunks: Array<{ chunk: string; end: number }>;
  ended?: Record<string, unknown>;
}

function patchShell(
  items: Item[],
  itemId: number,
  patch: (it: ShellItem) => Partial<ShellItem>,
): Item[] {
  return items.map((it) =>
    it.kind === "shell" && it.id === itemId ? { ...it, ...patch(it) } : it,
  );
}

export function useShellRuns(deps: {
  setItems: Dispatch<SetStateAction<Item[]>>;
  nextId: () => number;
  liveText: LiveTextStore;
  /** Put the caret back in the input once a confirmation is answered. */
  focusComposer: () => void;
  toast: (message: string, kind?: "error" | "warning") => void;
}): ShellRuns {
  const { setItems, nextId, liveText, focusComposer, toast } = deps;
  const [shellTrusted, setTrusted] = useState(false);
  const trustedRef = useRef(false);
  const projectRef = useRef(0);
  // runId → row, and row → what to run once it is approved.
  const rowsByRunRef = useRef(new Map<string, number>());
  const runsByRowRef = useRef(new Map<number, { runId: string; command: string }>());
  const receivedRef = useRef(new Map<string, ReceivedRun>());

  const applyTrust = useCallback((trusted: boolean) => {
    trustedRef.current = trusted;
    setTrusted(trusted);
  }, []);

  const detachShellRuns = useCallback(() => {
    projectRef.current++;
    applyTrust(false);
    for (const id of runsByRowRef.current.keys()) liveText.release(id);
    rowsByRunRef.current.clear();
    runsByRowRef.current.clear();
    receivedRef.current.clear();
  }, [applyTrust, liveText]);

  const start = useCallback(
    (itemId: number, confirmed: boolean) => {
      const run = runsByRowRef.current.get(itemId);
      if (!run) return;
      liveText.begin(itemId, "");
      setItems((prev) =>
        patchShell(prev, itemId, () => ({ status: "running", startedAt: Date.now() })),
      );
      void runShellCommand(run.runId, run.command, confirmed).then((res) => {
        if (res.ok || runsByRowRef.current.get(itemId) !== run) return;
        liveText.release(itemId);
        if (res.error === "confirmation_required") {
          // Trust was turned off elsewhere: ask in this row instead.
          applyTrust(false);
          setItems((prev) => patchShell(prev, itemId, () => ({ status: "confirm" })));
          return;
        }
        rowsByRunRef.current.delete(run.runId);
        runsByRowRef.current.delete(itemId);
        setItems((prev) =>
          patchShell(prev, itemId, () => ({ status: "failed", error: res.error })),
        );
      });
    },
    [applyTrust, liveText, setItems],
  );

  const submitShell = useCallback(
    (command: string, cwd: string) => {
      const id = nextId();
      const runId = newShellRunId();
      rowsByRunRef.current.set(runId, id);
      runsByRowRef.current.set(id, { runId, command });
      const trusted = trustedRef.current;
      setItems((prev) => [
        ...prev,
        {
          kind: "shell",
          id,
          runId,
          command,
          cwd,
          status: trusted ? "running" : "confirm",
          output: "",
        },
      ]);
      if (trusted) start(id, false);
    },
    [nextId, setItems, start],
  );

  const confirm = useCallback(
    (itemId: number, choice: ShellChoice) => {
      if (!runsByRowRef.current.has(itemId)) return;
      focusComposer();
      if (choice === "cancel") {
        const run = runsByRowRef.current.get(itemId);
        if (run) rowsByRunRef.current.delete(run.runId);
        runsByRowRef.current.delete(itemId);
        setItems((prev) => patchShell(prev, itemId, () => ({ status: "declined" })));
        return;
      }
      start(itemId, true);
      if (choice === "always") {
        applyTrust(true);
        void setShellTrust(true).catch(() => {
          applyTrust(false);
          toast("Couldn't save that setting. Commands will still ask first.", "error");
        });
      }
    },
    [applyTrust, focusComposer, setItems, start, toast],
  );

  const stop = useCallback((itemId: number) => {
    const run = runsByRowRef.current.get(itemId);
    if (run) void cancelShellCommand(run.runId);
  }, []);

  const refreshShellTrust = useCallback(async () => {
    const project = projectRef.current;
    const trusted = await getShellTrust();
    if (project === projectRef.current) applyTrust(trusted);
  }, [applyTrust]);

  const revokeShellTrust = useCallback(async () => {
    applyTrust(false);
    try {
      applyTrust(await setShellTrust(false));
    } catch {
      toast("Couldn't save that setting. Try again.", "error");
      await refreshShellTrust();
    }
  }, [applyTrust, refreshShellTrust, toast]);

  const markShellShared = useCallback(() => setItems(withShellShared), [setItems]);

  const finish = useCallback(
    (itemId: number, runId: string, d: Record<string, unknown>): void => {
      const output = liveText.get(itemId) ?? "";
      rowsByRunRef.current.delete(runId);
      runsByRowRef.current.delete(itemId);
      setItems((prev) =>
        patchShell(prev, itemId, (it) => ({
          status: "done",
          output: output || it.output,
          exitCode: typeof d.exitCode === "number" ? d.exitCode : null,
          durationMs: typeof d.durationMs === "number" ? d.durationMs : undefined,
          cancelled: d.cancelled === true,
          truncated: d.displayTruncated === true,
          restored: false,
          ...(typeof d.error === "string" ? { error: d.error } : {}),
          shared: false,
        })),
      );
      liveText.release(itemId);
    },
    [liveText, setItems],
  );

  const adoptShellRuns = useCallback(
    (items: readonly Item[]): void => {
      for (const it of items) {
        if (it.kind !== "shell" || it.status !== "running" || !it.restored) continue;
        const { id, runId, command } = it;
        const before = rowsByRunRef.current.get(runId);
        if (before === id) continue;
        if (before !== undefined) {
          liveText.release(before);
          runsByRowRef.current.delete(before);
        }
        rowsByRunRef.current.set(runId, id);
        runsByRowRef.current.set(id, { runId, command });
        const from = it.outputEnd ?? 0;
        const received = receivedRef.current.get(runId) ?? { from, chunks: [] };
        received.from = from;
        received.chunks = received.chunks.filter(({ end }) => end > from);
        receivedRef.current.set(runId, received);
        liveText.begin(id, it.output + received.chunks.map(({ chunk }) => chunk).join(""));
        if (received.ended) finish(id, runId, received.ended);
      }
    },
    [finish, liveText],
  );

  const handleShellEvent = useCallback(
    (e: SidecarEvent): boolean => {
      if (e.type !== "shell_output" && e.type !== "shell_end") return false;
      const d = (typeof e.data === "object" && e.data !== null ? e.data : {}) as Record<
        string,
        unknown
      >;
      const runId = typeof d.id === "string" ? d.id : "";
      const itemId = rowsByRunRef.current.get(runId);
      // Without a row yet, the run may be in the history still being read: keep what it said.
      const received = receivedRef.current.get(runId) ?? { from: 0, chunks: [] };
      receivedRef.current.set(runId, received);
      if (e.type === "shell_output") {
        if (typeof d.chunk !== "string") return true;
        const end = typeof d.end === "number" ? d.end : Number.POSITIVE_INFINITY;
        if (end <= received.from) return true;
        received.chunks.push({ chunk: d.chunk, end });
        if (itemId !== undefined) liveText.append(itemId, d.chunk);
        return true;
      }
      // Kept after the row is done too: a history read before the end brings it back as running.
      received.ended = d;
      if (itemId !== undefined) finish(itemId, runId, d);
      return true;
    },
    [finish, liveText],
  );

  return {
    shellTrusted,
    detachShellRuns,
    adoptShellRuns,
    refreshShellTrust,
    revokeShellTrust,
    submitShell,
    confirm,
    stop,
    markShellShared,
    handleShellEvent,
  };
}
