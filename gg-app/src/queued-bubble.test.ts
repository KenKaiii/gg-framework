import { describe, expect, it } from "vitest";
import { queueIdsForBubbles, reconcileQueue, resumedQueue, withQueuedRows } from "./queued-bubble";
import type { Item } from "./transcript-item";

const bubble = (id: number, text: string, queued = true): Item => ({
  kind: "user",
  id,
  text,
  ...(queued ? { queued: true } : {}),
});

describe("queue resume", () => {
  it("retains a button merge while restoring its queued bubble", () => {
    const prAnswer = { url: "https://github.com/acme/app/pull/9", answer: "ship" as const };
    const messages = [{ id: "a", text: "Ship it: merge acme/app#9.", prAnswer }];
    expect(withQueuedRows([], messages, () => 1)).toMatchObject([{ queued: true, prAnswer }]);
  });

  it("uses the latest queue membership with the matching snapshots' images, even for identical captions", () => {
    const a = { id: "a", text: "", images: ["data:image/png;base64,AAAA"] };
    const b = { id: "b", text: "", images: ["data:image/png;base64,BBBB"] };
    const c = { id: "c", text: "", images: ["data:image/png;base64,CCCC"] };
    const queue = resumedQueue({ count: 3, messages: [a, b, c] }, null, {
      count: 2,
      messages: [
        { id: "b", text: "", next: true },
        { id: "c", text: "" },
      ],
    });
    expect(queue?.messages[0]?.next).toBe(true);
    const rows = withQueuedRows([bubble(1, "")], queue!.messages, () => 2);
    expect(rows).toMatchObject([
      { id: 1, images: b.images },
      { id: 2, images: c.images },
    ]);
    expect(withQueuedRows(rows, queue!.messages, () => 3)).toEqual(rows);
  });
});

describe("queueIdsForBubbles", () => {
  it("gives each queued bubble its queue entry, so it can be cancelled from the chat", () => {
    // The queued strip above the composer was dropped (opening and folding it
    // bounced the pinned chat); its cancel now lives on the bubble itself.
    const items = [bubble(1, "old", false), bubble(2, "check the logs"), bubble(3, "stop")];
    const queue = [
      { id: "q1", text: "check the logs" },
      { id: "q2", text: "stop" },
    ];
    expect([...queueIdsForBubbles(items, queue)]).toEqual([
      [2, { id: "q1", next: false }],
      [3, { id: "q2", next: false }],
    ]);
  });

  it("pairs identical messages in order", () => {
    const items = [bubble(1, "again"), bubble(2, "again")];
    const queue = [
      { id: "q1", text: "again" },
      { id: "q2", text: "again" },
    ];
    expect(queueIdsForBubbles(items, queue).get(2)?.id).toBe("q2");
  });

  it("offers no cancel once the agent is already taking the message", () => {
    const items = [bubble(1, "go")];
    expect(queueIdsForBubbles(items, [{ id: "q1", text: "go", delivering: true }]).size).toBe(0);
    expect(queueIdsForBubbles(items, []).size).toBe(0);
  });
});

describe("queueIdsForBubbles modes", () => {
  it("says which queued messages wait for the next turn", () => {
    const items = [bubble(1, "steer me"), bubble(2, "after")];
    const queue = [
      { id: "q1", text: "steer me" },
      { id: "q2", text: "after", next: true },
    ];
    const ids = queueIdsForBubbles(items, queue);
    expect(ids.get(1)).toEqual({ id: "q1", next: false });
    expect(ids.get(2)).toEqual({ id: "q2", next: true });
  });
});

it("keeps media and paused model on a reconnect racing a caption edit", () => {
  const images = ["data:image/png;base64,AAAA"];
  const messages = [{ id: "a", text: "new", next: true, model: "fast", modelError: "Unavailable" }];
  const queue = resumedQueue({ count: 1, messages: [{ id: "a", text: "old", images }] }, null, {
    count: 1,
    messages,
  });
  const rows = withQueuedRows([], queue!.messages, () => 1);
  expect(rows).toMatchObject([{ text: "new", images }]);
  expect(queueIdsForBubbles(rows, messages).get(1)).toEqual({
    id: "a",
    next: true,
    model: "fast",
    modelError: "Unavailable",
  });
});

it("edits duplicate captions in place without moving media or cancelling the wrong id", () => {
  const a = {
    id: "a",
    text: "same",
    next: true,
    model: "one",
    images: ["data:image/png;base64,AAAA"],
  };
  const b = { ...a, id: "b", model: "two", images: ["data:image/png;base64,BBBB"] };
  let id = 0;
  const initial = withQueuedRows([], [a, b], () => ++id);
  const changed = { ...b, text: "new" };
  const rows = reconcileQueue(initial, [a, b], [a, changed], new Set());
  expect(rows).toMatchObject([
    { id: 1, images: a.images },
    { id: 2, text: "new", images: b.images },
  ]);
  expect(reconcileQueue(rows, [a, changed], [changed], new Set(["a"]))).toEqual([rows[1]]);
  expect(queueIdsForBubbles(rows, [a, changed]).get(2)).toEqual({
    id: "b",
    next: true,
    model: "two",
  });
});
