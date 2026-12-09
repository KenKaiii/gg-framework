import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./agent", () => ({ previewHistory: vi.fn() }));

import { clearPreviews, prefetchPreview, PREVIEW_FRESH_MS, readyPreview } from "./session-preview";
import type { HistoryEntry } from "./agent";

const rows: HistoryEntry[] = [{ role: "user", text: "hi" }];

afterEach(() => clearPreviews());

describe("session previews", () => {
  it("fetches once, then hands the landed preview over at once", async () => {
    const fetch = vi.fn(async () => rows);
    expect(readyPreview("/s/a.jsonl", false, 0)).toBeUndefined();
    await prefetchPreview("/s/a.jsonl", "/p", false, 0, fetch);
    await prefetchPreview("/s/a.jsonl", "/p", false, 10, fetch);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(readyPreview("/s/a.jsonl", false, 20)).toBe(rows);
  });

  it("lets a working session's preview go stale quickly, a finished one's slowly", async () => {
    const fetch = vi.fn(async () => rows);
    await prefetchPreview("/s/a.jsonl", "/p", true, 0, fetch);
    expect(readyPreview("/s/a.jsonl", true, PREVIEW_FRESH_MS.working + 1)).toBeUndefined();
    expect(readyPreview("/s/a.jsonl", false, PREVIEW_FRESH_MS.working + 1)).toBe(rows);
    await prefetchPreview("/s/a.jsonl", "/p", true, PREVIEW_FRESH_MS.working + 1, fetch);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("has nothing to hand over when the read failed", async () => {
    await prefetchPreview("/s/a.jsonl", "/p", false, 0, async () => {
      throw new Error("down");
    });
    expect(readyPreview("/s/a.jsonl", false, 1)).toBeUndefined();
  });
});
