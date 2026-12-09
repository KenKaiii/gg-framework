import { describe, expect, it } from "vitest";
import {
  changesReply,
  latestPrCards,
  prAnswerFrom,
  prCardAnswers,
  prCardItem,
  prLabel,
  shipReply,
  withPrCards,
} from "./pr-card";

const pr = {
  owner: "acme",
  repo: "web-app",
  number: 42,
  url: "https://github.com/acme/web-app/pull/42",
};

describe("PR replies", () => {
  it("names the PR and reads a sent reply back", () => {
    expect(prLabel(pr)).toBe("acme/web-app#42");
    expect(shipReply(pr)).toBe("Ship it: merge acme/web-app#42.");
    expect(prAnswerFrom(pr, shipReply(pr))).toBe("ship");
    expect(prAnswerFrom(pr, `${changesReply(pr)}rename the flag`)).toBe("changes");
    expect(prAnswerFrom(pr, "Ship it: merge acme/web-app#4.")).toBeUndefined();
    expect(prAnswerFrom({ ...pr, number: 4 }, shipReply(pr))).toBeUndefined();
  });
});

describe("PR cards in the transcript", () => {
  const card = (id: number, number = 42) => ({
    kind: "pr_card" as const,
    id,
    pr: { ...pr, number, url: `https://github.com/acme/web-app/pull/${number}` },
  });
  const user = (id: number, text: string) => ({ kind: "user" as const, id, text });
  const reply = { kind: "assistant" as const, id: 2, text: "Opened it." };

  it("replaces an older card for the same PR", () => {
    const next = withPrCards([card(1), reply, card(3, 7)], [card(4)]);
    expect(next.map((it) => it.id)).toEqual([2, 3, 4]);
    expect(latestPrCards([card(1), reply, card(4)]).map((it) => it.id)).toEqual([2, 4]);
  });

  it("reads each card's answer from a later reply", () => {
    const items = [
      user(0, shipReply(pr)),
      card(1),
      card(2, 7),
      user(3, `${changesReply({ ...pr, number: 7 })}rename it`),
    ];
    const answers = prCardAnswers(items);
    expect(answers.get(1)).toBeUndefined();
    expect(answers.get(2)).toBe("changes");
    expect(prCardAnswers([...items, user(4, shipReply(pr))]).get(1)).toBe("ship");
  });

  it("prefers the answer a card's button sent, even with its words edited", () => {
    const other = { ...pr, number: 7, url: "https://github.com/acme/web-app/pull/7" };
    const items = [
      card(1),
      card(2, 7),
      {
        ...user(3, "please rename the flag"),
        prAnswer: { url: other.url, answer: "changes" as const },
      },
      user(4, shipReply(other)),
    ];
    const answers = prCardAnswers(items);
    expect(answers.get(2)).toBe("changes");
    expect(answers.get(1)).toBeUndefined();
  });

  it("builds a card item from the sidecar's card", () => {
    expect(prCardItem({ ...pr, after: "ship" }, 5)).toEqual({
      kind: "pr_card",
      id: 5,
      pr,
      after: "ship",
    });
    expect(prCardItem(pr, 6)).toEqual({ kind: "pr_card", id: 6, pr });
  });
});
