// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { AskQuestion, AskUserPrompt } from "./ask-user";
import { AskBand } from "./AskBand";
import { closeAsks, dropSupersededAsks, markAskDeferred, mergeAskAnswers } from "./ask-user";

const prompt = (...questions: AskQuestion[]): AskUserPrompt => ({ id: "ask-1", questions });

const flag = prompt({
  id: "flag",
  question: "Flip the flag for everyone now?",
  kind: "confirm",
  options: [
    { label: "Yes, flip it", value: "yes" },
    { label: "Not yet", value: "no" },
  ],
});

afterEach(cleanup);

describe("AskBand", () => {
  it("draws nothing in the chat while the question is open (it is asked in the message box)", () => {
    const { container } = render(<AskBand prompt={flag} />);
    expect(container.innerHTML).toBe("");
  });

  it("credits Ken's answer", () => {
    render(<AskBand prompt={flag} answers={{ flag: "yes" }} sent answeredBy="ken" />);
    expect(screen.getByText("Ken: yes")).toBeTruthy();
  });

  it("dissolves into its answered line when answered live, not when restored answered", () => {
    const band = (sent: boolean): React.ReactElement => (
      <AskBand prompt={flag} answers={sent ? { flag: "yes" } : {}} sent={sent} />
    );
    const live = render(band(false));
    live.rerender(band(true));
    expect(live.container.querySelector(".ask-band.is-done")?.classList).toContain("dissolve-in");
    // Answered live: the answer bubble sweeps its shimmer (CSS runs it twice).
    expect(live.container.querySelector(".ask-answered-bubble")?.classList).toContain("is-live");
    cleanup();

    const restored = render(band(true));
    expect(restored.container.querySelector(".ask-band.is-done")?.classList).not.toContain(
      "dissolve-in",
    );
    expect(restored.container.querySelector(".ask-answered-bubble")?.classList).not.toContain(
      "is-live",
    );
    cleanup();

    // Answered just now, then moved to the end of the chat as a new row: it
    // mounts already sent, yet its shimmer still marks the moment. (The row
    // itself dissolves in, so the band adds no second dissolve.)
    const moved = render(<AskBand prompt={flag} answers={{ flag: "yes" }} sent answeredLive />);
    expect(moved.container.querySelector(".ask-answered-bubble")?.classList).toContain("is-live");
    expect(moved.container.querySelector(".ask-band.is-done")?.classList).not.toContain(
      "dissolve-in",
    );
  });

  it("collapses to the answer as a user bubble", () => {
    render(
      <AskBand
        prompt={prompt(
          { id: "a", question: "Flip the flag?", kind: "confirm" },
          { id: "b", question: "Which checks?", kind: "multi" },
        )}
        answers={{ a: "Yes", b: ["Tests", "Build"] }}
        sent
      />,
    );
    // The reply is a message the user sent, so it renders as a user bubble on
    // the right, with the same shimmer as the "ideal?" hook.
    const bubble = document.querySelector(".ask-band.is-done .ask-answered-bubble");
    expect(bubble?.classList.contains("user-msg")).toBe(true);
    expect(bubble?.querySelector(".shimmer-text")?.textContent).toBe("Yes · Tests, Build");
    // Restored already answered: the shimmer rests rather than sweeping.
    expect(bubble?.classList.contains("is-live")).toBe(false);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("says so when the question was cancelled before an answer", () => {
    render(<AskBand prompt={flag} cancelled />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText(/no longer needs an answer/)).toBeTruthy();
  });
});

describe("markAskDeferred / closeAsks", () => {
  type Row = {
    kind: string;
    id: string;
    prompt?: AskUserPrompt;
    sent?: boolean;
    deferred?: boolean;
    cancelled?: boolean;
  };
  const withId = (id: string, extra: { sent?: boolean } = {}): Row => ({
    kind: "ask",
    id: `row-${id}`,
    prompt: { id, questions: [] },
    ...extra,
  });

  it("flags only the matching open question as deferred", () => {
    const items = [withId("a"), withId("b"), withId("a", { sent: true })];
    const out = markAskDeferred(items, "a");
    expect(out.map((it) => it.deferred === true)).toEqual([true, false, false]);
  });

  it("closes the listed open questions and nothing else", () => {
    const items: Row[] = [withId("a"), withId("b"), { kind: "user", id: "u" }];
    const out = closeAsks(items, ["a"]);
    expect(out.map((it) => it.cancelled === true)).toEqual([true, false, false]);
  });
});

describe("mergeAskAnswers", () => {
  const questions: AskQuestion[] = [
    { id: "a", question: "A?", kind: "confirm" },
    { id: "b", question: "B?", kind: "confirm" },
  ];

  it("stays incomplete until every question in the band has an answer", () => {
    const first = mergeAskAnswers(undefined, { a: "yes" }, questions);
    expect(first).toEqual({ answers: { a: "yes" }, complete: false });
    // Only now may the parked tool call settle — a half-filled form never lands.
    expect(mergeAskAnswers(first.answers, { b: "no" }, questions)).toEqual({
      answers: { a: "yes", b: "no" },
      complete: true,
    });
  });

  it("lets a later answer replace an earlier one for the same question", () => {
    const merged = mergeAskAnswers({ a: "yes" }, { a: "no" }, [questions[0]!]);
    expect(merged).toEqual({ answers: { a: "no" }, complete: true });
  });

  it("treats a multi-select array as one answer", () => {
    expect(mergeAskAnswers(undefined, { a: ["x", "y"] }, [questions[0]!])).toEqual({
      answers: { a: ["x", "y"] },
      complete: true,
    });
  });
});

// What a send does to the transcript. The sidecar releases the parked tool call
// as soon as the prompt lands, so a still-open band is unanswerable from that
// moment on and must not stay on screen offering buttons that reach nobody.
describe("dropSupersededAsks", () => {
  const band = (
    id: number,
    extra: Partial<{ sent: boolean; cancelled: boolean }> = {},
  ): { kind: string; id: number; sent?: boolean; cancelled?: boolean } => ({
    kind: "ask",
    id,
    ...extra,
  });

  it("drops an unanswered band when the user sends a prompt instead", () => {
    expect(dropSupersededAsks([band(1)])).toEqual([]);
  });

  it("keeps answered and cancelled bands — they are history, not live questions", () => {
    const items = [band(1, { sent: true }), band(2, { cancelled: true }), band(3)];
    expect(dropSupersededAsks(items)).toEqual([
      band(1, { sent: true }),
      band(2, { cancelled: true }),
    ]);
  });

  it("leaves every other transcript row untouched", () => {
    const items = [band(1), { kind: "user", id: 2 }, { kind: "assistant", id: 3 }];
    expect(dropSupersededAsks(items)).toEqual([
      { kind: "user", id: 2 },
      { kind: "assistant", id: 3 },
    ]);
  });
});
