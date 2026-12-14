import { expect, it } from "vitest";
import {
  hideRows,
  hideSessions,
  markHidden,
  nextAfterDelete,
  pruneHidden,
} from "./session-deletes";
import type { ModeRow, SidebarProject, SidebarSession } from "./useWindowSessions";

const session = (path: string): SidebarSession => ({
  key: path,
  title: path,
  path,
  status: "ok",
  windowLabel: null,
  here: false,
  mode: "code",
  when: "",
});
const project: SidebarProject = {
  name: "app",
  path: "/app",
  sessions: [session("/s/a.jsonl"), session("/s/b.jsonl")],
  busy: false,
};
const rows: ModeRow[] = project.sessions.map((s) => ({ session: s, project }));

it("hides deleting sessions from projects and rows, keeping identity when none match", () => {
  const none = new Map<string, boolean>();
  expect(hideSessions([project], none)[0]).toBe(project);
  const hidden = markHidden(none, ["/s/a.jsonl"], false);
  expect(hideSessions([project], hidden)[0]!.sessions.map((s) => s.path)).toEqual(["/s/b.jsonl"]);
  expect(hideRows(rows, hidden).map((r) => r.session.path)).toEqual(["/s/b.jsonl"]);
  const other = markHidden(none, ["/s/z.jsonl"], false);
  expect(hideRows(rows, other)).toBe(rows);
});

it("forgets a deleted session once the lists stop showing it, never one still deleting", () => {
  let hidden = markHidden(new Map(), ["/s/a.jsonl", "/s/b.jsonl"], false);
  hidden = markHidden(hidden, ["/s/a.jsonl"], true);
  // Still listed (the lists haven't reloaded yet): kept hidden.
  expect(pruneHidden(hidden, { projects: [[project]], rows: [] })).toBe(hidden);
  // Reloaded without it: the deleted one is forgotten, the one still deleting stays.
  const pruned = pruneHidden(hidden, { projects: [[{ ...project, sessions: [] }]], rows: [] });
  expect([...pruned.keys()]).toEqual(["/s/b.jsonl"]);
  // A failed delete is unhidden.
  expect(markHidden(pruned, ["/s/b.jsonl"], null).size).toBe(0);
});

it("goes on to the newest other session in the same folder, never one going or open elsewhere", () => {
  const at = (path: string, activeMs: number, over: Partial<SidebarSession> = {}): ModeRow => ({
    session: { ...session(path), activeMs, ...over },
    project,
  });
  const rows = [
    at("/s/a.jsonl", 9),
    at("/s/b.jsonl", 5),
    at("/s/c.jsonl", 8, { windowLabel: "other" }),
    at("/s/d.jsonl", 7, { archived: true }),
    at("/s/e.jsonl", 6),
    { ...at("/s/f.jsonl", 10), project: { ...project, path: "/elsewhere" } },
  ];
  const going = new Set(["/s/a.jsonl"]);
  expect(nextAfterDelete(rows, "/app/", going)?.session.path).toBe("/s/e.jsonl");
  expect(nextAfterDelete([at("/s/a.jsonl", 9)], "/app", going)).toBeNull();
});
