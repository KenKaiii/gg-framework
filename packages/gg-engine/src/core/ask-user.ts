/**
 * Soft deadline for an `ask_user` call when someone is likely watching (a
 * plain interactive run). Past it the tool stops blocking: the agent proceeds
 * on its best guess while the question stays answerable in the app.
 */
import type { AnsweredQuestion } from "@kenkaiiii/gg-protocol";
import type { ImageContent, TextContent, ToolResultContent, VideoContent } from "@kenkaiiii/gg-ai";

export const ASK_USER_INTERACTIVE_DEADLINE_MS = 30 * 60_000;

/** Play coders work in the background, so a question must not hold up their job for long. */
export const ASK_USER_PLAY_DEADLINE_MS = 5 * 60_000;

/**
 * Soft deadline when nobody is watching — autopilot (Ken), task run-all
 * sweeps and scheduled prompts. Short, so an unattended run does not stall.
 */
export const ASK_USER_UNATTENDED_DEADLINE_MS = 2 * 60_000;

/**
 * The longest an `ask_user` call can block (the largest soft deadline). The
 * tool's own execution timeout is derived from this.
 */
export const ASK_USER_TIMEOUT_MS = Math.max(
  ASK_USER_INTERACTIVE_DEADLINE_MS,
  ASK_USER_UNATTENDED_DEADLINE_MS,
);

/** Pick the soft deadline for a run, by whether a human is likely watching. */
export function askSoftDeadlineMs(unattended: boolean, play = false): number {
  if (unattended) return ASK_USER_UNATTENDED_DEADLINE_MS;
  return play ? ASK_USER_PLAY_DEADLINE_MS : ASK_USER_INTERACTIVE_DEADLINE_MS;
}

/** One selectable answer. `value` is what the agent gets back; `label` is UI. */
export interface AskOption {
  label: string;
  value?: string;
  /** One short line under the label, for rows the user has to weigh up. */
  hint?: string;
  /** Marks the agent's recommendation. Tagged in the UI, never preselected. */
  recommended?: boolean;
}

export type AskQuestionKind = "confirm" | "choice" | "multi" | "text";

export interface AskQuestion {
  /** Stable key this question's answer is returned under. */
  id: string;
  question: string;
  kind: AskQuestionKind;
  /** Optional one-line elaboration shown under the question. */
  detail?: string;
  /** Choices for `choice`/`multi`. `confirm` defaults to Yes/No when omitted. */
  options?: AskOption[];
  /** Whether the free-text escape is offered (default true, forced on `text`). */
  allowOther?: boolean;
}

export interface AskUserRequest {
  questions: AskQuestion[];
}

/** The frame a host broadcasts so its UI can render the band. */
export interface AskUserPrompt extends AskUserRequest {
  requestAt?: number;
  id: string;
}

export type AskUserResult =
  | {
      action: "answer";
      answers: Record<string, string | string[]>;
      /** Autopilot Ken answered in the user's place. */
      by?: "ken";
    }
  /**
   * No answer. `superseded` means the user replied with a message of their own
   * instead of picking — the question is moot, but they are still talking.
   */
  | {
      action: "cancel";
      superseded?: boolean;
      message?: string;
      /** The reply's attachments as model-ready blocks (images, file notes). */
      attachments?: Array<TextContent | ImageContent | VideoContent>;
    }
  /**
   * The soft deadline passed with no answer. The question stays open; a later
   * answer is delivered to the agent as a message (see `onLateAnswer`).
   */
  | { action: "deferred" };

/** An answer that arrived after the tool call had already moved on. */
export interface LateAskAnswer {
  prompt: AskUserPrompt;
  answers: Record<string, string | string[]>;
}

/**
 * Questions parked on the user. A question is either *pending* (the tool call
 * is blocked on it) or *deferred* (its soft deadline passed, the agent moved
 * on, but the user can still answer it).
 */
export interface AskUserBridge {
  /** Park a question: broadcasts it, resolves on answer, cancel or soft deadline. */
  park: (request: AskUserRequest) => Promise<AskUserResult>;
  /**
   * Answer or dismiss an open question. A deferred question's answer goes to
   * `onLateAnswer`. False when the id is not open (settled, superseded, closed).
   */
  settle: (id: string, result: AskUserResult) => boolean;
  /**
   * Release every pending question with `result` (default: cancel) and close
   * every deferred one — for run abort, a superseding user message, teardown.
   */
  cancelAll: (result?: AskUserResult) => void;
  /** Close deferred questions without touching a pending one (session reset). */
  closeDeferred: () => void;
  /** Questions the turn is currently blocked on. */
  readonly pendingCount: number;
  /** Questions past their soft deadline that can still be answered. */
  readonly deferredCount: number;
  /** Ids of every question that can still be answered (pending or deferred). */
  readonly openIds: () => string[];
  /**
   * Every question that can still be answered, in the order asked, so a
   * reconnecting window can show the cards again (a reload lost them, leaving
   * the agent waiting on a question nobody could see).
   */
  readonly openPrompts: () => Array<{ prompt: AskUserPrompt; deferred: boolean }>;
}

export interface AskUserBridgeOptions {
  broadcast: (prompt: AskUserPrompt) => void;
  /** Soft deadline in ms, read when each question is parked. */
  timeoutMs?: number | (() => number);
  /** The soft deadline passed: the agent proceeds, the question stays open. */
  onTimeout?: (prompt: AskUserPrompt) => void;
  /** A deferred question was answered. Called at most once per question. */
  onLateAnswer?: (late: LateAskAnswer) => void;
  /** Deferred questions closed without an answer (superseded, cancelled, reset). */
  onClosed?: (ids: string[]) => void;
}

export function createAskUserBridge(opts: AskUserBridgeOptions): AskUserBridge {
  const pending = new Map<
    string,
    {
      prompt: AskUserPrompt;
      resolve: (result: AskUserResult) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  const deferred = new Map<string, AskUserPrompt>();
  let seq = 0;

  const deadline = (): number => {
    const t = opts.timeoutMs;
    if (typeof t === "function") return t();
    return t ?? ASK_USER_INTERACTIVE_DEADLINE_MS;
  };

  const release = (id: string, result: AskUserResult): boolean => {
    const entry = pending.get(id);
    if (!entry) return false;
    pending.delete(id);
    clearTimeout(entry.timer);
    entry.resolve(result);
    return true;
  };

  const closeDeferred = (): void => {
    if (deferred.size === 0) return;
    const ids = [...deferred.keys()];
    deferred.clear();
    opts.onClosed?.(ids);
  };

  return {
    park: (request) =>
      new Promise<AskUserResult>((resolve) => {
        // A newer question supersedes any older one still waiting past its
        // deadline: the agent has moved on to a new decision point.
        closeDeferred();
        const prompt: AskUserPrompt = { ...request, id: `ask-${++seq}` };
        const timer = setTimeout(() => {
          if (!pending.has(prompt.id)) return;
          deferred.set(prompt.id, prompt);
          opts.onTimeout?.(prompt);
          release(prompt.id, { action: "deferred" });
        }, deadline());
        timer.unref?.();
        pending.set(prompt.id, { prompt, resolve, timer });
        opts.broadcast(prompt);
      }),
    settle: (id, result) => {
      if (release(id, result)) return true;
      const prompt = deferred.get(id);
      if (!prompt) return false;
      deferred.delete(id);
      if (result.action === "answer") opts.onLateAnswer?.({ prompt, answers: result.answers });
      return true;
    },
    cancelAll: (result) => {
      for (const id of [...pending.keys()]) release(id, result ?? { action: "cancel" });
      closeDeferred();
    },
    closeDeferred,
    get pendingCount() {
      return pending.size;
    },
    get deferredCount() {
      return deferred.size;
    },
    openIds: () => [...pending.keys(), ...deferred.keys()],
    openPrompts: () => [
      ...[...deferred.values()].map((prompt) => ({ prompt, deferred: true })),
      ...[...pending.values()].map(({ prompt }) => ({ prompt, deferred: false })),
    ],
  };
}

/**
 * What the model reads when the soft deadline passes. Short on purpose; the
 * safety line is the part that matters — a guessed answer must never license
 * an action the user cannot take back.
 */
export const ASK_DEFERRED_RESULT =
  "No answer yet — the user has not responded. Do not wait and do not ask again: proceed " +
  "on your best judgment and state the assumption you made. The question stays open; a " +
  'later reply arrives as a message starting "Late answer to:". On a guessed answer do only ' +
  "safe, reversible work. Do NOT delete data, push, publish, deploy, pay, send messages or " +
  "take any other destructive, costly or externally visible action — leave those for the user.";

/**
 * Render the user's answers as the tool result the model reads.
 *
 * Questions are echoed alongside their answers so the model never has to
 * remember what `store` meant, and an unanswered question is stated as such
 * rather than silently missing.
 */
export function formatAskResult(questions: AskQuestion[], result: AskUserResult): string {
  if (result.action === "deferred") return ASK_DEFERRED_RESULT;
  if (result.action === "cancel") {
    if (result.superseded) {
      // The message itself, not a promise that it follows: a transport that
      // queues it behind the current turn (Claude Code) would leave the model
      // waiting on a message it can't see yet.
      const attached = (result.attachments?.length ?? 0) > 0;
      if (result.message?.trim()) {
        return (
          "The user skipped the question and replied with this message instead:\n\n" +
          `<user_message>\n${result.message.trim()}\n</user_message>\n\n` +
          (attached ? "Their attachments follow. " : "") +
          "Treat it as their answer and continue. Do not ask this again."
        );
      }
      if (attached) {
        return (
          "The user skipped the question and replied with the attachments below instead. " +
          "Treat them as their answer and continue. Do not ask this again."
        );
      }
      return (
        "The user ignored the question and sent their own message instead. " +
        "It arrives next — treat it as their answer and continue. Do not ask this again."
      );
    }
    return (
      "The user did not answer (they dismissed the question). Do not ask again — " +
      "state the assumption you are proceeding with, or stop and wait for them."
    );
  }
  const lines = questions.map((q) => {
    const answer = result.answers[q.id];
    const text = Array.isArray(answer) ? answer.join(", ") : answer;
    return `${q.question}\n→ ${text?.trim() ? text.trim() : "(no answer)"}`;
  });
  if (result.by === "ken") {
    return `${KEN_ANSWER}${lines.join("\n\n")}\n\n${KEN_ANSWER_SAFETY}`;
  }
  return `${USER_ANSWER}${lines.join("\n\n")}`;
}

const KEN_ANSWER = "Autopilot Ken answered for the user:\n\n";
const USER_ANSWER = "The user answered:\n\n";

/** Ken is not the user: his pick never licenses an action that can't be undone. */
const KEN_ANSWER_SAFETY =
  "This is Ken's call, not the user's. On it alone do NOT delete data, push, publish, deploy, " +
  "pay, send messages or take any other destructive, costly or externally visible action — " +
  "leave those for the user.";

// Recover the settled card from the saved tool result, never from a deferred or skipped question.
export function restoredAskAnswer(
  id: string,
  raw: unknown,
  result: string,
): AnsweredQuestion | null {
  const byKen = result.startsWith(KEN_ANSWER);
  if (!byKen && !result.startsWith(USER_ANSWER)) return null;
  if (!Array.isArray(raw) || !raw.length) return null;
  const questions: AnsweredQuestion["prompt"]["questions"] = [];
  for (const q of raw) {
    if (
      typeof q?.id !== "string" ||
      typeof q.question !== "string" ||
      !["text", "confirm", "choice", "multi"].includes(q.kind)
    )
      return null;
    questions.push({ id: q.id, question: q.question, kind: q.kind });
  }
  let body = result.slice(byKen ? KEN_ANSWER.length : USER_ANSWER.length);
  if (byKen) body = body.split(`\n\n${KEN_ANSWER_SAFETY}`)[0]!;
  const pairs: [string, string][] = [];
  for (const [i, q] of questions.entries()) {
    const prefix = `${q.question}\n→ `;
    if (!body.startsWith(prefix)) return null;
    const next = questions[i + 1];
    const end = next ? body.indexOf(`\n\n${next.question}\n→ `, prefix.length) : body.length;
    if (end < 0) return null;
    pairs.push([q.id, body.slice(prefix.length, end)]);
    body = body.slice(end + 2);
  }
  return {
    prompt: { id, questions },
    answers: Object.fromEntries(pairs),
    ...(byKen ? { answeredBy: "ken" as const } : {}),
  };
}

/** The tool result: {@link formatAskResult}'s text, plus a reply's attachments. */
export function askResultContent(
  questions: AskQuestion[],
  result: AskUserResult,
): ToolResultContent {
  const text = formatAskResult(questions, result);
  const attachments = result.action === "cancel" ? (result.attachments ?? []) : [];
  return attachments.length > 0 ? [{ type: "text", text }, ...attachments] : text;
}

const LATE_ANSWER_NOTE =
  "You asked this earlier and continued on an assumption. If this answer differs, " +
  "adjust the affected work; if it matches, carry on.";

/**
 * Frame a late answer as a message to the agent. It names the question it
 * answers, because by now the agent has moved on and may have asked others.
 */
export function formatLateAnswer(late: LateAskAnswer, note = LATE_ANSWER_NOTE): string {
  const body = late.prompt.questions
    .map((q) => {
      const answer = late.answers[q.id];
      const text = Array.isArray(answer) ? answer.join(", ") : answer;
      return `Late answer to: ${q.question}\n→ ${text?.trim() ? text.trim() : "(no answer)"}`;
    })
    .join("\n\n");
  return `${body}\n\n(${note})`;
}

/** Where a late answer goes: the host's existing user-message queue. */
export interface LateAnswerSink {
  /** Queue a user message; drained as mid-run steering by a live run. */
  queueMessage: (text: string) => number;
  /** True while a run (or a run-owning cycle) can still drain the queue. */
  isBusy: () => boolean;
  /** The queue changed (so clients can refresh their queued strip). */
  onQueued?: () => void;
  /** No run is live: start one from the queue (the host's stranded-queue drain). */
  startIdleRun: () => void;
}

/**
 * Deliver a late answer through the existing queue rather than a new channel:
 * a live run drains it at its next steering boundary; an idle session runs it
 * as the next user turn.
 */
export function deliverLateAnswer(late: LateAskAnswer, sink: LateAnswerSink, note?: string): void {
  sink.queueMessage(formatLateAnswer(late, note));
  sink.onQueued?.();
  if (!sink.isBusy()) sink.startIdleRun();
}
