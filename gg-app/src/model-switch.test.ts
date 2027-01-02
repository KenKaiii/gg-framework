import { describe, expect, it } from "vitest";
import { addModelSwitch, mergeModelSwitches } from "./model-switch";
import type { Item } from "./transcript-item";

const user: Item = { kind: "user", id: 1, text: "hi" };
const reply: Item = { kind: "assistant", id: 2, text: "hello" };

describe("addModelSwitch", () => {
  it("waits for the first message", () => {
    expect(addModelSwitch([], "a", "b")).toEqual([]);
  });

  it("adds a line after the chat has started", () => {
    expect(addModelSwitch([user, reply], "a", "b", 9)).toEqual([
      user,
      reply,
      { kind: "model_switch", id: 9, from: "a", to: "b" },
    ]);
  });

  it("merges back-to-back switches, keeping the first model and the newest", () => {
    const once = addModelSwitch([user], "a", "b", 9);
    expect(addModelSwitch(once, "b", "c")).toEqual([
      user,
      { kind: "model_switch", id: 9, from: "a", to: "c" },
    ]);
  });

  it("drops the line when it lands back where it started, or never moved", () => {
    const once = addModelSwitch([user], "a", "b", 9);
    expect(addModelSwitch(once, "b", "a")).toEqual([user]);
    expect(addModelSwitch([user], "a", "a")).toEqual([user]);
  });
});

describe("mergeModelSwitches", () => {
  it("applies the same rules to reopened history", () => {
    const items: Item[] = [
      { kind: "model_switch", id: 5, from: "x", to: "a" },
      user,
      { kind: "model_switch", id: 6, from: "a", to: "b" },
      { kind: "model_switch", id: 7, from: "b", to: "c" },
      reply,
    ];
    expect(mergeModelSwitches(items)).toEqual([
      user,
      { kind: "model_switch", id: 6, from: "a", to: "c" },
      reply,
    ]);
  });
});
