// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

describe("sections and view", () => {
  beforeEach(() => vi.resetModules());
  const stored = (): { id: string; name: string; keys: string[] }[] =>
    JSON.parse(localStorage.getItem("gg-sidebar-sections") ?? "[]") as never;

  it("keeps pinned and grouped conversations in place after compaction", async () => {
    const store = await import("./session-marks");
    store.setPinned("/s/first.jsonl", true);
    store.setPinned("/s/other.jsonl", true);
    const id = store.createSection("Work", ["/s/grouped.jsonl"]);
    store.moveSessionMarks("/s/first.jsonl.gz", "/s/latest.jsonl");
    store.moveSessionMarks("/s/grouped.jsonl", "/s/new.jsonl");
    expect([...store.sessionMarks().pinned]).toEqual(["/s/latest.jsonl", "/s/other.jsonl"]);
    expect(stored()).toEqual([{ id, name: "Work", keys: ["/s/new.jsonl"] }]);
  });

  it("makes, renames and deletes a section, moving rows in and out", async () => {
    const store = await import("./session-marks");
    store.setPinned("/s/a.jsonl", true);
    const id = store.createSection("  Release   work ", ["/s/a.jsonl.gz", "/s/b.jsonl"]);
    expect(stored()).toEqual([{ id, name: "Release work", keys: ["/s/a.jsonl", "/s/b.jsonl"] }]);
    // Moving in unpins, so the row shows in its section.
    expect(JSON.parse(localStorage.getItem("gg-sidebar-pinned") ?? "[]")).toEqual([]);
    const other = store.createSection("Later");
    store.moveToSection(["/s/b.jsonl"], other);
    expect(stored().map((s) => s.keys)).toEqual([["/s/a.jsonl"], ["/s/b.jsonl"]]);
    store.moveToSection(["/s/a.jsonl"], null);
    expect(stored()[0]?.keys).toEqual([]);
    store.renameSection(other, "Someday");
    store.renameSection(other, "   ");
    expect(stored()[1]?.name).toBe("Someday");
    store.deleteSection(id);
    expect(stored().map((s) => s.name)).toEqual(["Someday"]);
    expect(store.createSection(" ")).toBe("");
  });

  it("finds a row's section and drops a deleted session from it", async () => {
    const store = await import("./session-marks");
    const id = store.createSection("Bugs", ["/s/c.jsonl"]);
    expect(store.sectionOf(store.sessionMarks(), "/s/c.jsonl.gz")?.id).toBe(id);
    store.forgetSession("/s/c.jsonl");
    expect(store.sectionOf(store.sessionMarks(), "/s/c.jsonl")).toBeUndefined();
    expect(stored()[0]?.keys).toEqual([]);
  });

  it("drops malformed stored sections and keeps a key in its first section", async () => {
    localStorage.setItem(
      "gg-sidebar-sections",
      JSON.stringify([
        { id: "a", name: "One", keys: ["/s/a.jsonl", 3] },
        { id: "b", name: "", keys: [] },
        { id: "c", name: "Two", keys: ["/s/a.jsonl", "/s/b.jsonl"] },
        null,
      ]),
    );
    localStorage.setItem("gg-sidebar-view", JSON.stringify({ group: "none", sort: "weird" }));
    const m = (await import("./session-marks")).sessionMarks();
    expect(m.sections).toEqual([
      { id: "a", name: "One", keys: ["/s/a.jsonl"] },
      { id: "c", name: "Two", keys: ["/s/b.jsonl"] },
    ]);
    expect(m.view).toEqual({ group: "none", sort: "active" });
  });

  it("remembers the view", async () => {
    const store = await import("./session-marks");
    expect(store.sessionMarks().view).toEqual({ group: "project", sort: "active" });
    store.setSidebarLayout({ sort: "created" });
    store.setSidebarLayout({ group: "none" });
    expect(JSON.parse(localStorage.getItem("gg-sidebar-view") ?? "{}")).toEqual({
      group: "none",
      sort: "created",
    });
  });
});
