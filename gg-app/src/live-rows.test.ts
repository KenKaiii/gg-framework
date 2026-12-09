import { describe, expect, it } from "vitest";
import type { Item } from "./App";
import { createLiveTextStore } from "./live-text";
import { withLiveRows } from "./live-rows";

const reply = (id: number, text: string): Item => ({ kind: "assistant", id, text });
const tools = (id: number, ...calls: string[]): Item => ({
  kind: "tools",
  id,
  tools: calls.map((toolCallId) => ({ toolCallId, name: "bash", args: {}, status: "running" })),
});

describe("withLiveRows", () => {
  it("keeps the unsaved reply, tool calls and compaction when a loaded transcript replaces the view", () => {
    const store = createLiveTextStore();
    store.begin(9, "<div>half");
    const loaded: Item[] = [{ kind: "user", id: 1, text: "hi", command: false }, tools(2, "a")];
    const shown: Item[] = [
      reply(5, "old"),
      tools(6, "a", "b"),
      { kind: "compaction", id: 7, status: "running" },
      reply(9, ""),
    ];
    expect(withLiveRows(loaded, shown, store)).toEqual([
      ...loaded,
      tools(6, "b"),
      { kind: "compaction", id: 7, status: "running" },
      reply(9, ""),
    ]);
  });

  it("doesn't add a reply twice once its turn was saved, and passes through with nothing live", () => {
    const store = createLiveTextStore();
    store.begin(9, "half");
    const saved = [reply(1, "the other half")];
    expect(withLiveRows(saved, [reply(9, "")], store)).toBe(saved);
    expect(withLiveRows(saved, [reply(4, "x"), tools(3)], createLiveTextStore())).toBe(saved);
  });
});
