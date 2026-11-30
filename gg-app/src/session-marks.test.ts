// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { NO_MARKS, arrangeByMarks, sessionKey, type SessionMarks } from "./session-marks";

afterEach(() => localStorage.clear());

const rows = ["/s/a.jsonl", "/s/b.jsonl.gz", "/s/c.jsonl", "/s/d.jsonl"];
const marks = (over: Partial<SessionMarks>): SessionMarks => ({ ...NO_MARKS, ...over });

describe("session marks", () => {
  it("puts pinned sessions first and drops archived ones, keeping recency order", () => {
    const m = marks({
      pinned: new Set(["/s/c.jsonl", "/s/b.jsonl"]),
      archived: new Set(["/s/a.jsonl"]),
    });
    expect(arrangeByMarks(rows, (r) => r, m)).toEqual([
      "/s/b.jsonl.gz",
      "/s/c.jsonl",
      "/s/d.jsonl",
    ]);
  });

  it("lists archived sessions again when asked", () => {
    const m = marks({ archived: new Set(["/s/a.jsonl"]), showArchived: true });
    expect(arrangeByMarks(rows, (r) => r, m)).toEqual(rows);
  });

  it("treats an archive and its plain file as one session", () => {
    expect(sessionKey("/s/b.jsonl.gz")).toBe("/s/b.jsonl");
  });
});

describe("session mark store", () => {
  it("remembers pins and archives on this computer, and archiving unpins", async () => {
    const store = await import("./session-marks");
    store.setPinned("/s/a.jsonl.gz", true);
    expect(JSON.parse(localStorage.getItem("gg-sidebar-pinned") ?? "[]")).toEqual(["/s/a.jsonl"]);
    store.setArchived("/s/a.jsonl", true);
    expect(JSON.parse(localStorage.getItem("gg-sidebar-pinned") ?? "[]")).toEqual([]);
    expect(JSON.parse(localStorage.getItem("gg-sidebar-archived") ?? "[]")).toEqual(["/s/a.jsonl"]);
    store.forgetSession("/s/a.jsonl");
    expect(JSON.parse(localStorage.getItem("gg-sidebar-archived") ?? "[]")).toEqual([]);
  });
});
