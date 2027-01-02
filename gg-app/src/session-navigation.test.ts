// @vitest-environment jsdom
import { expect, it } from "vitest";
import {
  adjacentVisit,
  confirmVisit,
  emptyNavigation,
  forgetVisits,
  type SessionVisit,
} from "./session-navigation";
import { continueSession } from "./session-continuations";

const session = (name: string, view: SessionVisit["view"] = "code"): SessionVisit => ({
  sessionPath: `/visits/${name}.jsonl`,
  view,
  title: name,
  cwd: "/app",
  mode: view === "chat" || view === "motion" ? view : "code",
});
const a = session("A");
const b = session("B", "chat");
const c = session("C", "play");
const history = () => [a, b, c].reduce((h, v) => confirmVisit(h, v), emptyNavigation);

it("branches on a new confirmed visit, not a failed or superseded selection", () => {
  const abc = history();
  const candidate = adjacentVisit(abc, -1, (v) => v)!.visit;
  expect(candidate).toBe(b);
  expect(abc.cursor).toBe(2);
  const back = confirmVisit(abc, b, candidate);
  expect(adjacentVisit(back, 1, (v) => v)?.visit).toBe(c);
  const branch = confirmVisit(back, session("D", "goal"), a);
  expect(branch.visits.map((v) => v.title)).toEqual(["A", "B", "D"]);
  expect(adjacentVisit(branch, 1, (v) => v)).toBeNull();
  expect(confirmVisit(abc, c, candidate).cursor).toBe(2);
});

it("skips other windows and deleted visits, and resolves a compacted or archived conversation in place", () => {
  const abc = history();
  expect(adjacentVisit(abc, -1, (v) => (v === b ? null : v))?.visit).toBe(a);
  const ac = forgetVisits(abc, (v) => v === b);
  expect(ac.cursor).toBe(1);
  const moved = session("moved");
  continueSession(a.sessionPath, moved.sessionPath);
  expect(confirmVisit(ac, { ...a }, a).cursor).toBe(0);
  const back = confirmVisit(ac, moved, a);
  expect(back.cursor).toBe(0);
  const archived = confirmVisit(back, { ...moved, sessionPath: moved.sessionPath + ".gz" });
  expect(archived.visits).toHaveLength(2);
  expect(adjacentVisit(archived, 1, (v) => v)?.visit).toBe(c);
});

it("keeps both neighbours reachable when the current visit is deleted", () => {
  const middle = confirmVisit(history(), b, b);
  const gap = forgetVisits(middle, (v) => v === b);
  expect(adjacentVisit(gap, -1, (v) => v)?.visit).toBe(a);
  expect(adjacentVisit(gap, 1, (v) => v)?.visit).toBe(c);
  const back = confirmVisit(gap, a, a);
  expect(adjacentVisit(back, -1, (v) => v)).toBeNull();
  expect(adjacentVisit(back, 1, (v) => v)?.visit).toBe(c);
  expect(confirmVisit(gap, session("D")).visits.map((v) => v.title)).toEqual(["A", "D"]);
  const last = forgetVisits(history(), (v) => v === c);
  expect(adjacentVisit(last, -1, (v) => v)?.visit).toBe(b);
});

it("bounds visits and updates the current identity across a rename", () => {
  let h = emptyNavigation;
  for (let i = 0; i < 100; i++) h = confirmVisit(h, session(String(i)));
  expect(h.visits).toHaveLength(64);
  expect(h.cursor).toBe(63);
  h = confirmVisit(h, { ...session("99"), conversationId: "root" });
  h = confirmVisit(h, { ...session("renamed"), conversationId: "root" });
  expect(adjacentVisit(h, -1, (v) => v)?.visit.title).toBe("98");
});
