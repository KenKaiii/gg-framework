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

describe("pin order", () => {
  it("moves a pin before or after another, leaving the rest in place", async () => {
    const { placed } = await import("./session-marks");
    expect(placed(["a", "b", "c", "d"], "d", "b", false)).toEqual(["a", "d", "b", "c"]);
    expect(placed(["a", "b", "c", "d"], "a", "c", true)).toEqual(["b", "c", "a", "d"]);
    expect(placed(["a", "b"], "a", "zz", true)).toEqual(["a", "b"]);
  });

  it("keeps the order the user put pinned sessions and projects in", async () => {
    const store = await import("./session-marks");
    for (const p of ["/s/a.jsonl", "/s/b.jsonl", "/s/c.jsonl"]) store.setPinned(p, true);
    store.movePinned("/s/c.jsonl.gz", "/s/a.jsonl", false);
    expect(JSON.parse(localStorage.getItem("gg-sidebar-pinned") ?? "[]")).toEqual([
      "/s/c.jsonl",
      "/s/a.jsonl",
      "/s/b.jsonl",
    ]);
    store.setProjectPinned("/p/one", true);
    store.setProjectPinned("/p/two", true);
    store.moveProjectPinned("/p/one", "/p/two", true);
    expect(JSON.parse(localStorage.getItem("gg-sidebar-pinned-projects") ?? "[]")).toEqual([
      "/p/two",
      "/p/one",
    ]);
  });
});
