import { describe, expect, it, vi } from "vitest";
import type { Item } from "./App";
import { createLiveTextStore } from "./live-text";
import { prependRows } from "./history-pages";
import { keepShownRows, withLiveRows } from "./live-rows";
import type { SubAgentLine } from "./SubAgentFeed";

vi.mock("./agent", () => ({ listHistory: vi.fn() }));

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

  it("keeps repeated live prompts but does not duplicate a queued image delivered offline", () => {
    const image = {
      kind: "user" as const,
      id: 1,
      text: "look",
      images: ["data:image/png;base64,AAAA"],
    };
    const waiting = { ...image, id: 2, queued: true };
    const latest = { ...image, id: 3 };
    const saved = [
      { ...image, id: 4 },
      { ...image, id: 5 },
    ];
    const queued = new Set([waiting.id]);
    expect(withLiveRows(saved, [image, waiting, latest], createLiveTextStore(), 2, queued)).toEqual(
      [...saved, latest],
    );
    expect(withLiveRows([image], [image, waiting], createLiveTextStore(), 2, queued)).toEqual([
      image,
      waiting,
    ]);
    const delivered = { ...waiting, queued: false };
    expect(withLiveRows([image], [image, delivered], createLiveTextStore(), 2, queued)).toEqual([
      image,
      delivered,
    ]);
  });

  it("doesn't bring back finished runs' tool blocks that a compaction left out", () => {
    // After a compaction the loaded transcript starts at the summary, so old blocks aren't in it.
    const loaded: Item[] = [{ kind: "compaction", id: 1, status: "done" }];
    const old: Item = { ...(tools(4, "x") as Extract<Item, { kind: "tools" }>), endedAt: 100 };
    const live = tools(8, "y");
    expect(withLiveRows(loaded, [old, reply(5, "done"), live], createLiveTextStore())).toEqual([
      ...loaded,
      live,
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

describe("sub-agents across a load", () => {
  const agent = (toolCallId: string, status: SubAgentLine["status"], updatedAt: number) => ({
    toolCallId,
    status,
    async: true,
    activities: [],
    toolUseCount: 0,
    updatedAt,
  });
  const group = (id: number, ...agents: SubAgentLine[]): Item => ({
    kind: "subagent_group",
    id,
    agents,
  });
  const store = createLiveTextStore();

  it("keeps the later news when an agent finished while the history was read", () => {
    const loaded = [group(10, agent("a", "running", 5), agent("b", "running", 9))];
    // `b` was put back to work after the remembered view last saw it finish.
    const shown = [group(1, agent("a", "idle", 6), agent("b", "idle", 3))];
    expect(withLiveRows(loaded, shown, store, 4)).toEqual([
      group(10, agent("a", "idle", 6), agent("b", "running", 9)),
    ]);
  });

  it("moves a worker back to its original page without losing newer updates or other agents", () => {
    const old = [group(-2, agent("a", "running", 2), agent("b", "idle", 8))];
    const live = [
      group(4, agent("a", "idle", 3), agent("c", "starting", 4)),
      group(5, agent("b", "running", 7)),
    ];
    expect(prependRows(old, live)).toEqual([
      group(-2, agent("a", "idle", 3), agent("b", "idle", 8)),
      group(4, agent("c", "starting", 4)),
    ]);
  });

  it("keeps an agent that started during the read, once", () => {
    const loaded = [group(10, agent("a", "running", 5))];
    const shown = [group(6, agent("a", "running", 5), agent("b", "starting", 6))];
    expect(withLiveRows(loaded, shown, store, 4)).toEqual([
      ...loaded,
      group(6, agent("b", "starting", 6)),
    ]);
    expect(withLiveRows(loaded, shown, store, 6)).toEqual(loaded);
  });
});

describe("images being generated across a load", () => {
  const placeholder = (id: number, toolCallId: string): Item => ({
    kind: "generating_image",
    id,
    toolCallId,
    prompt: "a fox",
    gif: false,
    startedAt: 1,
  });
  const store = createLiveTextStore();

  it("puts an image that arrived during the read where its placeholder was", () => {
    const done: Item = { kind: "images", id: 6, toolCallId: "g1", images: [{ src: "data:," }] };
    const after = reply(11, "next");
    expect(withLiveRows([placeholder(10, "g1"), after], [done], store, 4)).toEqual([done, after]);
  });

  it("keeps one that started during the read, once", () => {
    const loaded = [placeholder(10, "g1")];
    const shown = [placeholder(5, "g1"), placeholder(6, "g2")];
    expect(withLiveRows(loaded, shown, store, 4)).toEqual([...loaded, placeholder(6, "g2")]);
  });
});

describe("keepShownRows", () => {
  const user = (id: number, text: string): Item => ({ kind: "user", id, text });

  it("keeps the remembered view when the fresh load matches it, so nothing redraws", () => {
    const shown = [user(1, "hi"), tools(2, "a"), reply(3, "done")];
    const loaded = [user(11, "hi"), tools(12, "a"), reply(13, "done")];
    expect(keepShownRows(loaded, shown)).toBe(shown);
  });

  it("updates the reply actions in place when only the completion marker changed", () => {
    const shown = reply(3, "done");
    const completedReply = { conversationId: "chat", runId: "run" };
    const loaded = { ...reply(13, "done"), completedReply };
    expect(keepShownRows([loaded], [shown])).toEqual([{ ...shown, completedReply }]);
    expect(keepShownRows([shown], [loaded])).toEqual([reply(13, "done")]);
  });

  it("keeps the matching start and takes the rest from the load", () => {
    const shown = [user(1, "hi"), tools(2, "a")];
    const loaded = [user(11, "hi"), tools(12, "a", "b"), reply(13, "more")];
    const kept = keepShownRows(loaded, shown);
    expect(kept[0]).toBe(shown[0]);
    expect(kept[2]).toBe(loaded[2]);
  });

  // Regression: a running chat's preview had its last turn's tools as finished, so
  // loading it swapped that row and drew every row after it again.
  it("updates a row that moved on in place, and keeps the rows after it", () => {
    const shown = [user(1, "hi"), tools(2, "a"), reply(3, "Reading"), user(4, "ok")];
    const loaded = [user(11, "hi"), tools(12, "a", "b"), reply(13, "Reading on"), user(14, "ok")];
    const kept = keepShownRows(loaded, shown);
    expect(kept.map((row) => row.id)).toEqual([1, 2, 3, 4]);
    expect(kept[1]).toEqual({ ...loaded[1], id: 2 });
    expect(kept[2]).toEqual({ ...loaded[2], id: 3 });
    expect(kept[3]).toBe(shown[3]);
  });

  it("uses the load as is when it starts differently", () => {
    const loaded = [user(11, "other")];
    expect(keepShownRows(loaded, [user(1, "hi")])).toBe(loaded);
  });
});
