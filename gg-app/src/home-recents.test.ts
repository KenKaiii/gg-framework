import { expect, it } from "vitest";
import type { PlayChannelState } from "./agent";
import { agoLabel, homeGroups, homeSelection, homeTarget, homeWork } from "./home-recents";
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

it("restores Home by identity, falling back in sidebar order without taking another window", () => {
  const old = row("Old file", 1, { conversationId: "same" });
  const moved = row("New file", 1, { conversationId: "same" });
  const goal = row("Goal", 2, { goal: true, path: null });
  const work = homeWork(
    [],
    [
      row("Elsewhere", 100, { windowLabel: "other" }),
      row("Latest", 10),
      row("Next", 8),
      row("Third", 5),
      moved,
      goal,
    ],
    [channel],
  );
  const order = ["chat", "code", "play", "motion", "goal"];
  expect(homeTarget(work, [], null)?.title).toBe("Studio");
  expect(homeTarget(work, order, null)?.title).toBe("Latest");
  expect(homeTarget(work, order, homeSelection(old))?.title).toBe("New file");
  expect(homeTarget(work, order, homeSelection(goal))?.title).toBe("Goal");
  expect(homeTarget(work, order, { channel: channel.id })?.title).toBe("Studio");
  expect(homeTarget(work, order, { channel: "deleted" })?.title).toBe("Latest");
  expect(homeTarget([], order, homeSelection(old))).toBeUndefined();
});

it("does not auto-open a captain whose file belongs to another window even after its folder moved", () => {
  const work = homeWork(
    [],
    [row("Chat", 1)],
    [{ ...channel, leadSessionPath: "/s/lead.jsonl" }],
    [
      {
        label: "other",
        mode: "play",
        cwd: "/old",
        sessionPath: "/s/lead.jsonl.gz",
        title: null,
        status: "idle",
      },
    ],
  );
  expect(homeTarget(work, [], { channel: channel.id })?.title).toBe("Chat");
  expect(homeGroups(work, "", 0)[0]?.rows[0]?.session.windowLabel).toBe("other");
});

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

it("lists each mode's latest three in the rail's order, leaving empty modes out", () => {
  const work = homeWork(
    [],
    [
      ...[1, 2, 3, 4].map((n) => row(`Chat ${n}`, n)),
      row("Goal", 5, { goal: true, mode: "code", path: null }),
      row("Code", 6, { mode: "code" }),
    ],
    [{ ...channel, lastActiveMs: 7, status: "asking" }],
  );
  const groups = homeGroups(work, "", 7 + 5 * 60_000);
  expect(groups.map((g) => g.label)).toEqual(["Play", "Code", "Chat", "Goals"]);
  expect(groups[2]!.rows.map((r) => r.session.title)).toEqual(["Chat 4", "Chat 3", "Chat 2"]);
  expect(groups[0]!.rows[0]).toMatchObject({
    channel: { id: "studio" },
    session: { title: "#Studio", status: "ask", when: "5m ago", path: null },
  });
  // A search lists every match, still grouped by mode.
  const found = homeGroups(work, "chat", 0);
  expect(found.map((g) => g.label)).toEqual(["Chat"]);
  expect(found[0]!.rows).toHaveLength(4);
});

it("lights the Play channel this window shows, like an open session", () => {
  const work = homeWork([], [], [channel]);
  expect(homeGroups(work, "", 0)[0]!.rows[0]!.session.here).toBe(false);
  expect(homeGroups(work, "", 0, "studio")[0]!.rows[0]!.session.here).toBe(true);
});

it("words a channel's last activity as the sidecar words a session's", () => {
  const now = 10 * 86_400_000;
  expect(agoLabel(0, now)).toBe("");
  expect(agoLabel(now - 30_000, now)).toBe("just now");
  expect(agoLabel(now - 3 * 3_600_000, now)).toBe("3h ago");
  expect(agoLabel(now - 86_400_000, now)).toBe("yesterday");
  expect(agoLabel(now - 3 * 86_400_000, now)).toBe("3d ago");
});
