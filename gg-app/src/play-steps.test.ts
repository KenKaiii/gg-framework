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
  it("hides a turn's tool blocks and keeps everything the agent says", () => {
    expect(
      hidden([you(1), say(2), tools(3), say(4), tools(5), say(6, "Done: all green.")]),
    ).toEqual([3, 5]);
  });

  it("keeps a message once shown, when a tool call follows it (regression)", () => {
    const update = say(2, "Quick update: found it, checking the rest.");
    expect(hidden([you(1), update])).toEqual([]);
    // The next tool call used to hide the message above it, so it vanished from the chat.
    expect(hidden([you(1), update, tools(3)])).toEqual([3]);
  });

  it("keeps a reply with no tool calls", () => {
    expect(hidden([you(1), say(2, "Hi."), you(3), say(4), say(5)])).toEqual([]);
  });

  it("hides nothing in an empty thread", () => {
    expect(hidden([])).toEqual([]);
  });
});
