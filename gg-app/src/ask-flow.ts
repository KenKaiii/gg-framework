import type { AskAnswers, AskOption, AskQuestion, AskUserPrompt } from "./ask-user";

export const askValueOf = (option: AskOption): string => option.value ?? option.label;

/** Free text is offered on every question unless the model opted out of it. */
export const askAllowsText = (q: AskQuestion): boolean =>
  q.kind === "text" || q.allowOther !== false;

/** One page's answer: typed text wins, else the picks (an array for a multi-select). */
export function pageAnswer(
  question: AskQuestion,
  picks: readonly string[],
  text: string,
): string | string[] | null {
  const typed = text.trim();
  if (typed && askAllowsText(question)) return typed;
  if (picks.length === 0) return null;
  if (question.kind === "multi") return [...picks];
  return picks[0] ?? null;
}

export const canAnswer = (question: AskQuestion, picks: readonly string[], text: string): boolean =>
  pageAnswer(question, picks, text) !== null;

/** A single choice replaces the pick; a multi-select toggles it. */
export function togglePick(
  question: AskQuestion,
  picks: readonly string[],
  value: string,
): string[] {
  if (question.kind !== "multi") return [value];
  return picks.includes(value) ? picks.filter((v) => v !== value) : [...picks, value];
}

/** Esc goes back a page, closes an untouched first page, and otherwise keeps a half-written answer. */
export function escAction(page: number, answerable: boolean): "back" | "close" | "none" {
  if (page > 0) return "back";
  return answerable ? "none" : "close";
}

export function askPlaceholder(question: AskQuestion, picked: boolean): string {
  if (question.kind === "text") return "Type your answer";
  if (!askAllowsText(question)) return "Pick an option above";
  return picked
    ? "Type your own answer, or leave this blank to use the selected option"
    : "Type your own answer, or pick an option above";
}

/** Where the user is in an open question: its page, picks and the text typed on pages left behind. */
export interface AskFlow {
  /** The question card's transcript item id: prompt ids (`ask-1`…) restart with every session. */
  askItemId: number | null;
  page: number;
  picks: Record<string, string[]>;
  texts: Record<string, string>;
}

export const freshAskFlow = (askItemId: number | null): AskFlow => ({
  askItemId,
  page: 0,
  picks: {},
  texts: {},
});

/** The flow for the card now open: a different card starts over. */
export const askFlowFor = (flow: AskFlow, askItemId: number | null): AskFlow =>
  flow.askItemId === askItemId ? flow : freshAskFlow(askItemId);

export type AskStep =
  | { kind: "stay" }
  | { kind: "page"; flow: AskFlow; input: string }
  | { kind: "send"; answers: AskAnswers };

/**
 * Next or Submit with `input` in the box: the next page (with the text it was
 * left with), or every answer once the last page is answered. An unanswered
 * earlier page is shown again instead of sending.
 */
export function advanceAsk(prompt: AskUserPrompt, flow: AskFlow, input: string): AskStep {
  const question = prompt.questions[flow.page];
  if (!question || !canAnswer(question, flow.picks[question.id] ?? [], input)) {
    return { kind: "stay" };
  }
  const texts = { ...flow.texts, [question.id]: input };
  const next = prompt.questions[flow.page + 1];
  if (next) {
    return {
      kind: "page",
      flow: { ...flow, page: flow.page + 1, texts },
      input: texts[next.id] ?? "",
    };
  }
  const answers: AskAnswers = {};
  for (const [index, q] of prompt.questions.entries()) {
    const answer = pageAnswer(q, flow.picks[q.id] ?? [], texts[q.id] ?? "");
    if (answer === null) {
      return { kind: "page", flow: { ...flow, page: index, texts }, input: texts[q.id] ?? "" };
    }
    answers[q.id] = answer;
  }
  return { kind: "send", answers };
}

/** Back a page: keeps what was typed here and puts the earlier page's text back. */
export function backAsk(
  prompt: AskUserPrompt,
  flow: AskFlow,
  input: string,
): { flow: AskFlow; input: string } | null {
  const current = prompt.questions[flow.page];
  const previous = prompt.questions[flow.page - 1];
  if (!current || !previous) return null;
  return {
    flow: { ...flow, page: flow.page - 1, texts: { ...flow.texts, [current.id]: input } },
    input: flow.texts[previous.id] ?? "",
  };
}
