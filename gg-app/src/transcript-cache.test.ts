import { describe, expect, it } from "vitest";
import { bookmark } from "./transcript-window";
import { createBookmarks, createTranscriptCache } from "./transcript-cache";

describe("createTranscriptCache", () => {
  it("recalls a session's transcript, archived or not, and keeps only the newest few", () => {
    const cache = createTranscriptCache<number>(2);
    cache.remember("/s/a.jsonl", [1]);
    cache.remember("/s/b.jsonl", [2]);
    expect(cache.recall("/s/a.jsonl.gz")).toEqual([1]);
    // Recalling a made it the newest, so c pushes out b.
    cache.remember("/s/c.jsonl", [3]);
    expect(cache.recall("/s/b.jsonl")).toBeUndefined();
    expect(cache.recall("/s/a.jsonl")).toEqual([1]);
    expect(cache.recall("/s/c.jsonl")).toEqual([3]);
  });

  it("forgets a session whose transcript is now empty", () => {
    const cache = createTranscriptCache<number>(2);
    cache.remember("/s/a.jsonl", [1]);
    cache.remember("/s/a.jsonl", []);
    expect(cache.recall("/s/a.jsonl")).toBeUndefined();
  });
});

it("keeps bounded bookmarks independent of transcript eviction and follows file changes", () => {
  const places = createBookmarks(2);
  const place = bookmark([{ kind: "user", id: 1, text: "hello" }], 0, 1, {
    id: 1,
    part: 0,
    offset: 5,
  })!;
  const session = { path: "/s/one.jsonl", conversationId: "root" };
  const cache = createTranscriptCache<number>(1);
  cache.remember(session.path, [1]);
  places.save(session, place);
  cache.remember("/s/two", [2]);
  expect(cache.recall(session.path)).toBeUndefined();
  expect(places.get({ path: "/s/other", conversationId: "root" })).toBe(place);
  expect(places.get({ path: session.path + ".gz" })).toBe(place);
  places.save({ path: "/s/two" }, place);
  places.save({ path: "/s/three" }, place);
  expect(places.get(session)).toBeUndefined();
  places.save({ path: "/s/two" }, null);
  expect(places.get({ path: "/s/two" })).toBeUndefined();
});

it("bounds parked nodes, data and views by recency and rejects changed rows", () => {
  const cache = createTranscriptCache<number>(5, 100, 10);
  for (let i = 0; i < 20; i++) cache.remember(String(i), [i], { key: i, nodes: 2 });
  expect(cache.parked()).toEqual([16, 17, 18, 19]);
  cache.recall("16");
  cache.remember("20", [20], { key: 20, nodes: 7 });
  expect(cache.parked()).toEqual([16, 20]);
  expect(cache.recall("16", Date.now() + 1000)).toBeUndefined();
  expect(cache.takeView("16", [99])).toBeUndefined();
  expect(cache.takeView("20", [20])).toBe(20);
  expect(cache.parked()).toEqual([]);
  cache.remember("huge", [1], { key: 21, nodes: 11 });
  expect(cache.recall("huge")).toBeUndefined();
  cache.remember("large", Array(60).fill(1));
  expect(cache.recall("large")).toBeUndefined();
});
