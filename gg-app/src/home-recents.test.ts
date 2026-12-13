import { expect, it } from "vitest";
import type { PlayChannelState } from "./agent";
import { homeWork, homeActivity } from "./home-recents";
import type { ModeRow, SidebarProject, SidebarSession } from "./useWindowSessions";

const project: SidebarProject = { path: "/p", name: "P", sessions: [], busy: false };
const row = (title: string, activeMs: number, patch?: Partial<SidebarSession>): ModeRow => ({
  project,
  session: {
    title,
    key: title,
    path: `/s/${title}.jsonl`,
    mode: "chat",
    status: "ok",
    when: "",
    windowLabel: null,
    here: false,
    activeMs,
    ...patch,
  },
});
const channel: PlayChannelState = {
  id: "studio",
  name: "Studio",
  dir: "/studio",
  createdAt: new Date(2).toISOString(),
  lead: { name: "Sam", critter: { body: "wide", eyes: "wide", ears: "cat", tint: "grey" } },
  about: {},
  watch: { ci: false, pr: false },
  projectWatch: {},
  allowSteps: [],
  status: "idle",
  coders: [],
  reading: [],
  folders: [],
};

it("mixes every mode by activity, not pin order, without duplicates", () => {
  const code = row("Code", 4, { mode: "code" });
  const recent = homeWork(
    [{ ...project, sessions: [code.session, code.session] }],
    [
      row("Older", 1, { pinned: true }),
      row("Video", 3, { mode: "motion" }),
      row("Chat", 5),
      row("Goal", 2, { goal: true, mode: "code", path: null }),
    ],
    [{ ...channel, lastActiveMs: 6 }],
  );
  expect(recent).toHaveLength(6);
  expect(recent.map((r) => r.mode)).toEqual(["play", "chat", "code", "motion", "goal", "chat"]);
});
it("keeps the open window for a compressed file and the newest activity", () => {
  const live = row("Live", 0, { path: "/s/saved.jsonl", windowLabel: "other" });
  const saved = row("Saved", 7, { path: "/s/saved.jsonl.gz" });
  for (const rows of [
    [live, saved],
    [saved, live],
  ]) {
    expect(homeWork([], rows, [])).toMatchObject([{ title: "Live", at: 7, row: live }]);
  }
});
it("uses creation when activity is missing and drops blank, archived and parked work", () => {
  expect(
    homeWork(
      [],
      [
        row("Empty", 10, { path: null }),
        row("Parked", 9, { parked: true }),
        row("Hidden", 8, { archived: true }),
      ],
      [],
    ),
  ).toEqual([]);
  const rows = [row("Old", 0), row("New", 0, { createdMs: 3 })];
  expect(homeWork([], rows, [channel]).map((r) => r.title)).toEqual(["New", "Studio", "Old"]);
});

it("counts distinct recent work across the local day boundary", () => {
  const today = new Date(2026, 2, 8).getTime();
  const rows = [
    row("Plan", today - 1, { status: "plan" }),
    row("Run", today, { status: "run" }),
    row("Limit", today + 1, { status: "limited" }),
  ];
  const groups = homeActivity(
    homeWork([], [...rows, ...rows], [{ ...channel, status: "asking" }]),
    today + 10,
  );
  expect(groups["Active today"].map((r) => r.title)).toEqual(["Limit", "Run"]);
  expect(groups.Working.map((r) => r.title)).toEqual(["Run"]);
  expect(groups["Needs you"].map((r) => r.title)).toEqual(["Limit", "Plan", "Studio"]);
});
