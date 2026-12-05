import { describe, expect, it } from "vitest";
import { createTranscriptCache } from "./transcript-cache";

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
