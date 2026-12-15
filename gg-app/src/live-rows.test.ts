import { describe, expect, it } from "vitest";
import type { Item } from "./App";
import { createLiveTextStore } from "./live-text";
import { keepShownRows, withLiveRows } from "./live-rows";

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

describe("keepShownRows", () => {
  const user = (id: number, text: string): Item => ({ kind: "user", id, text });

  it("keeps the remembered view when the fresh load matches it, so nothing redraws", () => {
    const shown = [user(1, "hi"), tools(2, "a"), reply(3, "done")];
    const loaded = [user(11, "hi"), tools(12, "a"), reply(13, "done")];
    expect(keepShownRows(loaded, shown)).toBe(shown);
  });

  it("keeps the matching start and takes the rest from the load", () => {
    const shown = [user(1, "hi"), tools(2, "a")];
    const loaded = [user(11, "hi"), tools(12, "a", "b"), reply(13, "more")];
    const kept = keepShownRows(loaded, shown);
    expect(kept[0]).toBe(shown[0]);
    expect(kept.slice(1)).toEqual(loaded.slice(1));
  });

  it("uses the load as is when it starts differently", () => {
    const loaded = [user(11, "other")];
    expect(keepShownRows(loaded, [user(1, "hi")])).toBe(loaded);
  });
});
