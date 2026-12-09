import { describe, expect, it } from "vitest";
import {
  advanceAsk,
  askPlaceholder,
  backAsk,
  canAnswer,
  escAction,
  askFlowFor,
  freshAskFlow,
  pageAnswer,
  togglePick,
} from "./ask-flow";
import type { AskQuestion, AskUserPrompt } from "./ask-user";

const choice: AskQuestion = {
  id: "a",
  question: "Which?",
  kind: "choice",
  options: [{ label: "One" }, { label: "Two", value: "2" }],
};
const multi: AskQuestion = { ...choice, id: "m", kind: "multi" };
const text: AskQuestion = { id: "t", question: "Name?", kind: "text" };
const closed: AskQuestion = { ...choice, id: "c", allowOther: false };

describe("pageAnswer", () => {
  it("prefers typed text over picks", () => {
    expect(pageAnswer(choice, ["One"], "  mine ")).toBe("mine");
  });
  it("falls back to the pick, or the picks for a multi-select", () => {
    expect(pageAnswer(choice, ["2"], " ")).toBe("2");
    expect(pageAnswer(multi, ["One", "2"], "")).toEqual(["One", "2"]);
  });
  it("is null with nothing picked or typed", () => {
    expect(pageAnswer(choice, [], "")).toBeNull();
    expect(canAnswer(text, [], "   ")).toBe(false);
    expect(canAnswer(text, [], "Ada")).toBe(true);
  });
  it("ignores typed text when free text is off", () => {
    expect(pageAnswer(closed, [], "typed")).toBeNull();
    expect(pageAnswer(closed, ["One"], "typed")).toBe("One");
  });
});

describe("togglePick", () => {
  it("replaces a single choice", () => {
    expect(togglePick(choice, ["One"], "2")).toEqual(["2"]);
  });
  it("toggles a multi-select", () => {
    expect(togglePick(multi, ["One"], "2")).toEqual(["One", "2"]);
    expect(togglePick(multi, ["One", "2"], "One")).toEqual(["2"]);
  });
});

describe("escAction", () => {
  it("goes back from a later page", () => {
    expect(escAction(1, true)).toBe("back");
    expect(escAction(2, false)).toBe("back");
  });
  it("closes an untouched first page and keeps a started one", () => {
    expect(escAction(0, false)).toBe("close");
    expect(escAction(0, true)).toBe("none");
  });
});

describe("askPlaceholder", () => {
  it("says what typing does", () => {
    expect(askPlaceholder(choice, false)).toBe("Type your own answer, or pick an option above");
    expect(askPlaceholder(choice, true)).toBe(
      "Type your own answer, or leave this blank to use the selected option",
    );
    expect(askPlaceholder(text, false)).toBe("Type your answer");
    expect(askPlaceholder(closed, false)).toBe("Pick an option above");
  });
});

describe("advanceAsk / backAsk", () => {
  const three: AskUserPrompt = { id: "p", questions: [choice, multi, text] };
  const start = freshAskFlow(1);

  it("stays put until the page has an answer", () => {
    expect(advanceAsk(three, start, "  ")).toEqual({ kind: "stay" });
  });

  it("pages forward, keeping typed text, and sends every answer from the last page", () => {
    const first = advanceAsk(three, { ...start, picks: { a: ["2"] } }, "");
    expect(first).toMatchObject({ kind: "page", input: "" });
    if (first.kind !== "page") throw new Error("expected a page");
    expect(first.flow.page).toBe(1);
    const picked = { ...first.flow, picks: { ...first.flow.picks, m: ["One", "2"] } };
    const second = advanceAsk(three, picked, "");
    if (second.kind !== "page") throw new Error("expected a page");
    expect(advanceAsk(three, second.flow, "Ada")).toEqual({
      kind: "send",
      answers: { a: "2", m: ["One", "2"], t: "Ada" },
    });
  });

  it("goes back with the earlier page's text and keeps this page's", () => {
    const flow = { ...start, page: 1, texts: { a: "my own" } };
    const back = backAsk(three, flow, "half");
    expect(back?.input).toBe("my own");
    expect(back?.flow).toMatchObject({ page: 0, texts: { a: "my own", m: "half" } });
    // Next again restores what was typed on page 2.
    const again = back && advanceAsk(three, back.flow, "my own");
    expect(again).toMatchObject({ kind: "page", input: "half" });
    expect(backAsk(three, start, "")).toBeNull();
  });
});

describe("askFlowFor", () => {
  it("starts a new card over even when its prompt id was used before", () => {
    // Prompt ids restart per session: a finished 3-page "ask-1" left on its last
    // page must not leave the next "ask-1" card pointing past its only question.
    const done = { ...freshAskFlow(4), page: 2, picks: { a: ["2"] } };
    expect(askFlowFor(done, 9)).toEqual(freshAskFlow(9));
    expect(askFlowFor(done, 4)).toBe(done);
  });
});
