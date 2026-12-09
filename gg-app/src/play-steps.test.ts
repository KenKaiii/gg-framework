import { describe, expect, it } from "vitest";
import { playHiddenSteps } from "./play-steps";
import type { Item, ToolRow, ToolsItem } from "./transcript-item";

const row = (id: string): ToolRow => ({
  toolCallId: id,
  name: "bash",
  args: { command: `echo ${id}` },
  status: "done",
});
const tools = (id: number): ToolsItem => ({ kind: "tools", id, tools: [row(`t${id}`)] });
const say = (id: number, text = "Working on it."): Item => ({ kind: "assistant", id, text });
const you = (id: number): Item => ({ kind: "user", id, text: "go" });

const hidden = (items: Item[]): number[] => [...playHiddenSteps(items)].sort((a, b) => a - b);

describe("playHiddenSteps", () => {
  it("hides the narration and tool blocks before the reply", () => {
    expect(
      hidden([you(1), say(2), tools(3), say(4), tools(5), say(6, "Done: all green.")]),
    ).toEqual([2, 3, 4, 5]);
  });

  it("keeps a reply with no tool calls", () => {
    expect(hidden([you(1), say(2, "Hi."), you(3), say(4), say(5)])).toEqual([]);
  });

  it("hides a turn still working, keeping the text after its newest tool", () => {
    expect(hidden([you(1), say(2), tools(3)])).toEqual([2, 3]);
    expect(hidden([you(1), say(2), tools(3), say(4, "So far")])).toEqual([2, 3]);
  });

  it("ends a run at anything that isn't the agent's", () => {
    const question = { kind: "question", id: 4 } as unknown as Item;
    expect(hidden([you(1), tools(2), say(3), question, say(5), tools(6), say(7)])).toEqual([
      2, 5, 6,
    ]);
  });

  it("hides nothing in an empty thread", () => {
    expect(hidden([])).toEqual([]);
  });
});
