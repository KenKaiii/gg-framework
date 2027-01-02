import { describe, expect, it } from "vitest";
import {
  NOW_KEEP_MS,
  RECENT_MS,
  arrangeSidebar,
  inProjectOrder,
  isLive,
  nextFinishing,
  nextHeld,
  nextHomes,
  nextLeft,
  oneList,
  placementOf,
  sectionGroups,
  sortRows,
  steadyOf,
  withoutMoved,
} from "./sidebar-now";
import type { SidebarProject, SidebarSession } from "./useWindowSessions";
import { tileStatus } from "./session-status";

const NOW = 10 * RECENT_MS;
const HOUR = 60 * 60 * 1000;

function row(key: string, over: Partial<SidebarSession> = {}): SidebarSession {
  return {
    key,
    title: key,
    path: `/s/${key}.jsonl`,
    status: "ok",
    windowLabel: null,
    here: false,
    mode: "code",
    when: "3h ago",
    activeMs: NOW - 3 * HOUR,
    ...over,
  };
}

function project(name: string, sessions: SidebarSession[], over: Partial<SidebarProject> = {}) {
  return { name, path: `/p/${name}`, sessions, busy: false, ...over } satisfies SidebarProject;
}

const keys = (rows: readonly { session: SidebarSession }[]): string[] =>
  rows.map((r) => r.session.key);

describe("arrangeSidebar", () => {
  it("lists working and waiting sessions from every project in Now", () => {
    const a = project("a", [row("a1", { status: "run" }), row("a2")]);
    const b = project("b", [row("b1", { status: "ask" })]);
    const out = arrangeSidebar({ projects: [a, b], unread: new Set(), nowMs: NOW });
    expect(keys(out.now)).toEqual(["b1", "a1"]);
    expect(out.active.find((s) => s.project === a)?.recent.map((s) => s.key)).toEqual(["a2"]);
    expect(out.active.find((s) => s.project === a)?.nowCounts).toEqual({ ask: 0, run: 1 });
    expect(out.active.find((s) => s.project === b)?.nowCounts).toEqual({ ask: 1, run: 0 });
  });

  it("keeps finished sessions worked in long ago in Now only while unread", () => {
    const done = row("done");
    const failed = row("failed", { status: "bad" });
    const p = project("a", [done, failed]);
    const unread = arrangeSidebar({
      projects: [p],
      unread: new Set(["/s/done.jsonl", "/s/failed.jsonl"]),
      nowMs: NOW,
    });
    // Worked in at the same time: they keep the project's order.
    expect(keys(unread.now)).toEqual(["done", "failed"]);
    const read = arrangeSidebar({ projects: [p], unread: new Set(), nowMs: NOW });
    expect(read.now).toEqual([]);
    expect(read.active[0]?.recent.map((s) => s.key)).toEqual(["done", "failed"]);
  });

  it("lists a window's new unsaved session in Now", () => {
    const fresh = row("window:w2", { path: null, status: "idle", windowLabel: "w2" });
    const out = arrangeSidebar({ projects: [project("a", [fresh])], unread: new Set() });
    expect(keys(out.now)).toEqual(["window:w2"]);
  });

  it("orders Now: needs you, working, then most recently worked in", () => {
    const p = project("a", [
      row("new", { path: null, status: "idle", windowLabel: "w", activeMs: undefined }),
      row("ok", { activeMs: NOW - 4 * HOUR }),
      row("bad", { status: "bad", activeMs: NOW - 3 * HOUR }),
      row("run", { status: "run" }),
      row("ask", { status: "ask" }),
    ]);
    const out = arrangeSidebar({
      projects: [p],
      unread: new Set(["/s/ok.jsonl", "/s/bad.jsonl"]),
      nowMs: NOW,
    });
    expect(keys(out.now)).toEqual(["ask", "run", "bad", "ok", "new"]);
  });

  it("ranks a plan to review with questions, and a limit with failures", () => {
    const p = project("a", [
      row("limited", { status: "limited" }),
      row("run", { status: "run" }),
      row("plan", { status: "plan" }),
    ]);
    const out = arrangeSidebar({
      projects: [p],
      unread: new Set(["/s/limited.jsonl"]),
      nowMs: NOW,
    });
    expect(keys(out.now)).toEqual(["plan", "run", "limited"]);
    expect(out.active[0]?.nowCounts).toEqual({ ask: 1, run: 1 });
    expect(isLive(row("x", { status: "plan" }), new Set())).toBe(true);
    expect(isLive(row("x", { status: "limited" }), new Set())).toBe(false);
  });

  it("moves live pinned sessions to Now and keeps the rest in Pinned", () => {
    const p = project("a", [
      row("p1", { pinned: true, status: "run" }),
      row("p2", { pinned: true }),
    ]);
    const out = arrangeSidebar({ projects: [p], unread: new Set(), nowMs: NOW });
    expect(keys(out.now)).toEqual(["p1"]);
    expect(keys(out.pinned)).toEqual(["p2"]);
  });

  it("keeps the open session where it was held", () => {
    const here = row("here", { here: true, status: "run", windowLabel: "main" });
    const out = arrangeSidebar({
      projects: [project("a", [here])],
      unread: new Set(),
      held: new Map([["here", "project"]]),
      nowMs: NOW,
    });
    expect(out.now).toEqual([]);
    expect(out.active[0]?.recent.map((s) => s.key)).toEqual(["here"]);
  });

  it("lists at most three sessions from the last two days, the rest as older", () => {
    const p = project("a", [
      row("r1"),
      row("r2"),
      row("r3"),
      row("r4"),
      row("old", { activeMs: NOW - RECENT_MS - HOUR }),
    ]);
    const [slice] = arrangeSidebar({ projects: [p], unread: new Set(), nowMs: NOW }).active;
    expect(slice?.recent.map((s) => s.key)).toEqual(["r1", "r2", "r3"]);
    expect(slice?.older.map((s) => s.key)).toEqual(["r4", "old"]);
  });

  it("counts a session with no time as recent (an older sidecar)", () => {
    const p = project("a", [row("x", { activeMs: undefined })]);
    const [slice] = arrangeSidebar({ projects: [p], unread: new Set(), nowMs: NOW }).active;
    expect(slice?.recent.map((s) => s.key)).toEqual(["x"]);
  });

  it("folds projects with nothing live or recent into Quiet", () => {
    const stale = project("stale", [row("s", { activeMs: NOW - 3 * RECENT_MS })]);
    const empty = project("empty", [], { activeMs: NOW - 3 * RECENT_MS });
    const added = project("added", [], { activeMs: NOW - HOUR });
    const busy = project("busy", [row("b", { status: "run", activeMs: 0 })]);
    const out = arrangeSidebar({
      projects: [stale, empty, added, busy],
      unread: new Set(),
      nowMs: NOW,
    });
    expect(out.quiet.map((s) => s.project.name)).toEqual(["stale", "empty"]);
    expect(out.active.map((s) => s.project.name)).toEqual(["added", "busy"]);
    expect(out.quiet[0]?.older.map((s) => s.key)).toEqual(["s"]);
  });
});

describe("nextHeld", () => {
  it("holds the open session's first place and drops it once it isn't open", () => {
    const unread = new Set<string>();
    const place = (s: SidebarSession) => placementOf(s, unread);
    const opened = row("a", { here: true });
    const held = nextHeld(new Map(), [opened], place);
    expect([...held]).toEqual([["a", "project"]]);
    // Just reading it: it stays where it was.
    expect(nextHeld(held, [opened], place)).toBe(held);
    // You send it something: it moves to Now and stays there while open.
    const working = nextHeld(held, [{ ...opened, status: "run" }], place);
    expect([...working]).toEqual([["a", "now"]]);
    expect([...nextHeld(working, [opened], place)]).toEqual([["a", "now"]]);
    expect(nextHeld(working, [{ ...opened, here: false, status: "run" }], place).size).toBe(0);
  });

  it("keeps a session left unsent listed in its project, past the recent cap", () => {
    const old = Date.now() - RECENT_MS * 2;
    const sessions = [1, 2, 3, 4].map((n) =>
      row(`s${n}`, { activeMs: Date.now() - NOW_KEEP_MS - n }),
    );
    const parked = row("new", { status: "idle", parked: true, activeMs: old });
    const { now, active } = arrangeSidebar({
      projects: [project("p", [parked, ...sessions])],
      unread: new Set(),
    });
    expect(now).toEqual([]);
    expect(active[0]!.recent.map((s) => s.key)).toContain("new");
  });

  it("treats a new unsaved window session as live", () => {
    expect(isLive(row("w", { path: null, status: "idle", windowLabel: "w" }), new Set())).toBe(
      true,
    );
  });
});

describe("nextFinishing", () => {
  const empty = {
    status: new Map(),
    linger: new Set<string>(),
    touched: new Map<string, number>(),
  };

  it("keeps a session that just finished in Now until its unread mark lands", () => {
    const working = nextFinishing(empty, [row("a", { status: "run" })], new Set());
    const done = nextFinishing(working, [row("a")], new Set());
    expect([...done.linger]).toEqual(["a"]);
    const p = project("p", [row("a")]);
    const out = arrangeSidebar({
      projects: [p],
      unread: new Set(),
      linger: done.linger,
      nowMs: NOW,
    });
    expect(keys(out.now)).toEqual(["a"]);
    // The mark landed: it's live on its own now.
    expect(nextFinishing(done, [row("a")], new Set(["/s/a.jsonl"])).linger.size).toBe(0);
  });

  it("doesn't hold one that was read, or the one open here", () => {
    const unreadDone = nextFinishing(empty, [row("a")], new Set(["/s/a.jsonl"]));
    expect(nextFinishing(unreadDone, [row("a")], new Set()).linger.size).toBe(0);
    const working = nextFinishing(empty, [row("h", { status: "run", here: true })], new Set());
    expect(nextFinishing(working, [row("h", { here: true })], new Set()).linger.size).toBe(0);
  });
});

describe("inProjectOrder", () => {
  it("keeps an opened row past the recent few where it was", () => {
    // Regression: opening the fifth row lifted it into the recent three, so with
    // the list shown in full it jumped above the rows it sat under.
    const rows = ["a", "b", "c", "d", "e", "f"].map((k) => row(k, { here: k === "e" }));
    const p = project("app", rows);
    const [slice] = arrangeSidebar({ projects: [p], unread: new Set(), nowMs: NOW }).active;
    expect(slice!.recent.map((s) => s.key)).toEqual(["a", "b", "c", "e"]);
    const shown = inProjectOrder(p, [...slice!.recent, ...slice!.older]);
    expect(shown.map((s) => s.key)).toEqual(["a", "b", "c", "d", "e", "f"]);
  });
});

describe("tileStatus", () => {
  it("picks a question over a limit over a plan, and nothing for working or done", () => {
    expect(tileStatus(["run", "plan", "limited", "ask"])).toBe("ask");
    expect(tileStatus(["plan", "limited", "ok"])).toBe("limited");
    expect(tileStatus(["run", "plan"])).toBe("plan");
    expect(tileStatus(["run", "ok", "bad", "stop", "idle"])).toBeNull();
  });
});

describe("Now's two hours", () => {
  it("keeps a read session in Now for two hours after it was last worked in", () => {
    const p = project("a", [
      row("fresh", { activeMs: NOW - HOUR }),
      row("stale", { activeMs: NOW - NOW_KEEP_MS - 1 }),
    ]);
    const out = arrangeSidebar({ projects: [p], unread: new Set(), nowMs: NOW });
    expect(keys(out.now)).toEqual(["fresh"]);
    expect(out.active[0]?.recent.map((s) => s.key)).toEqual(["stale"]);
    expect(out.expiresMs).toBe(NOW - HOUR + NOW_KEEP_MS);
    const later = arrangeSidebar({ projects: [p], unread: new Set(), nowMs: NOW + HOUR });
    expect(later.now).toEqual([]);
    expect(later.expiresMs).toBeNull();
  });

  it("counts a session this window saw finish before its file's time is read", () => {
    const working = nextFinishing(
      { status: new Map(), linger: new Set(), touched: new Map() },
      [row("a", { status: "run" })],
      new Set(),
      NOW,
    );
    const done = nextFinishing(working, [row("a")], new Set(), NOW);
    expect([...done.touched]).toEqual([["a", NOW]]);
    const out = arrangeSidebar({
      projects: [project("p", [row("a")])],
      unread: new Set(),
      touched: done.touched,
      nowMs: NOW + HOUR,
    });
    expect(keys(out.now)).toEqual(["a"]);
    // Two hours on, it's dropped.
    expect(nextFinishing(done, [row("a")], new Set(), NOW + NOW_KEEP_MS).touched.size).toBe(0);
  });

  it("lists the most recently worked in first, and leaves pinned ones in Pinned", () => {
    const p = project("a", [
      row("older", { activeMs: NOW - 90 * 60 * 1000 }),
      row("newer", { activeMs: NOW - 10 * 60 * 1000 }),
      row("pin", { pinned: true, activeMs: NOW - 5 * 60 * 1000 }),
    ]);
    const out = arrangeSidebar({ projects: [p], unread: new Set(), nowMs: NOW });
    expect(keys(out.now)).toEqual(["newer", "older"]);
    expect(keys(out.pinned)).toEqual(["pin"]);
  });

  it("moves the open session to Now as soon as it starts working", () => {
    const unread = new Set<string>();
    const place = (s: SidebarSession) => placementOf(s, unread, new Set(), new Map(), NOW);
    const opened = row("here", { here: true, windowLabel: "main" });
    const held = nextHeld(new Map(), [opened], place);
    const sent = { ...opened, status: "run" as const };
    const out = arrangeSidebar({
      projects: [project("a", [sent])],
      unread,
      held: nextHeld(held, [sent], place),
      nowMs: NOW,
    });
    expect(keys(out.now)).toEqual(["here"]);
  });
});

describe("clicking through sessions", () => {
  const open = { here: true, windowLabel: "main" };
  const lists = (out: ReturnType<typeof arrangeSidebar>) => ({
    now: keys(out.now),
    projects: out.active.map((s) => s.recent.map((r) => r.key)),
  });

  // Regression: an unread session from hours ago left Recents as you clicked the next one.
  it("keeps a session read in Now where it was once you open another", () => {
    const sessions = ["a", "b", "c"].map((k, i) => row(k, { activeMs: NOW - (3 + i) * HOUR }));
    let unread = new Set(sessions.map((s) => s.path!));
    let held: ReturnType<typeof nextHeld> = new Map();
    let left: ReturnType<typeof nextLeft> = new Map();
    const click = (key: string | null, nowMs: number) => {
      const rows = sessions.map((s) => (s.key === key ? { ...s, ...open } : s));
      const arrange = () => {
        const next = nextHeld(held, rows, (s) =>
          placementOf(s, unread, new Set(), new Map(), nowMs, left),
        );
        left = nextLeft(left, held, next, nowMs);
        held = next;
        return arrangeSidebar({ projects: [project("p", rows)], unread, held, left, nowMs });
      };
      arrange();
      // Opened: its unread mark clears just after.
      unread = new Set([...unread].filter((p) => p !== `/s/${key}.jsonl`));
      return arrange();
    };
    expect(keys(click("a", NOW).now)).toEqual(["a", "b", "c"]);
    expect(keys(click("b", NOW + 1).now)).toEqual(["a", "b", "c"]);
    expect(keys(click("c", NOW + 2).now)).toEqual(["a", "b", "c"]);
    expect(keys(click("a", NOW + 3).now)).toEqual(["a", "b", "c"]);
    const out = click("a", NOW + 4);
    // b was left first: it goes home two hours after that, and the list knows when.
    expect(out.expiresMs).toBe(NOW + 2 + NOW_KEEP_MS);
    expect(keys(click("a", NOW + 3 + NOW_KEEP_MS).now)).toEqual(["a"]);
  });

  it("keeps a pinned or sectioned session in Now as you leave it, for two hours", () => {
    const rows = [row("pin", { pinned: true }), row("sec", { section: "s" })];
    const left = nextLeft(
      new Map(),
      new Map([
        ["pin", "now"],
        ["sec", "now"],
      ]),
      new Map(),
      NOW,
    );
    const at = (nowMs: number) =>
      arrangeSidebar({ projects: [project("p", rows)], unread: new Set(), left, nowMs });
    expect(keys(at(NOW).now)).toEqual(["pin", "sec"]);
    const later = at(NOW + NOW_KEEP_MS);
    expect([keys(later.now), keys(later.pinned), keys(later.sectioned)]).toEqual([
      [],
      ["pin"],
      ["sec"],
    ]);
  });

  it("lets go of a session you pin or move, so it goes there at once", () => {
    const homes = nextHomes(new Map(), [row("a"), row("b")]);
    expect(nextHomes(homes, [row("a"), row("b", { status: "run" })])).toBe(homes);
    const pinned = nextHomes(homes, [row("a", { pinned: true }), row("b")]);
    const left = new Map([
      ["a", NOW],
      ["b", NOW],
      ["unlisted", NOW],
    ]);
    expect([...withoutMoved(left, homes, pinned).keys()]).toEqual(["b", "unlisted"]);
    expect(withoutMoved(left, homes, homes)).toBe(left);
  });

  it("keeps every session where it was listed while the pointer is in the list", () => {
    const old = { activeMs: NOW - 3 * RECENT_MS };
    const alpha = [row("a1"), row("a2"), row("a3"), row("a4")];
    const quiet = project("quiet", [row("q", old)]);
    const base = { unread: new Set<string>(), nowMs: NOW };
    const before = arrangeSidebar({
      ...base,
      projects: [project("alpha", [row("live", { status: "run" }), ...alpha]), quiet],
    });
    const steady = steadyOf(before);
    const news = [
      project("alpha", [
        row("elsewhere", { status: "run" }),
        row("live", old),
        ...alpha.map((s) => (s.key === "a2" || s.key === "a4" ? row(s.key, { status: "ask" }) : s)),
      ]),
      project("quiet", [row("q", { status: "run" })]),
    ];
    const during = arrangeSidebar({ ...base, projects: news, steady });
    expect(keys(during.now)).toEqual(["live"]);
    expect(during.active.map((s) => s.recent.map((r) => r.key))).toEqual([["a1", "a2", "a3"]]);
    expect(during.active[0]?.older.map((r) => r.key)).toEqual(["a4"]);
    expect(during.quiet.map((s) => s.project.name)).toEqual(["quiet"]);
    const after = arrangeSidebar({ ...base, projects: news });
    expect(keys(after.now)).toEqual(["a2", "a4", "elsewhere", "q"]);
    // Sending the open one something still moves it.
    const sent = { ...row("a1"), ...open, status: "run" as const };
    const mine = arrangeSidebar({
      ...base,
      projects: [project("alpha", [sent, ...alpha.slice(1)])],
      held: new Map([["a1", "now"]]),
      steady,
    });
    expect(keys(mine.now)).toEqual(["a1"]);
  });

  it("lists an opened older session without pushing a recent one out", () => {
    const rows = [1, 2, 3, 4, 5].map((n) => row(`s${n}`, { activeMs: NOW - (4 + n) * HOUR }));
    const at = (sessions: SidebarSession[]) =>
      lists(arrangeSidebar({ projects: [project("p", sessions)], unread: new Set(), nowMs: NOW }));
    expect(at(rows).projects).toEqual([["s1", "s2", "s3"]]);
    const opened = rows.map((r) => (r.key === "s5" ? { ...r, ...open } : r));
    expect(at(opened).projects).toEqual([["s1", "s2", "s3", "s5"]]);
    // One the lists don't have (opened from All sessions) has no time yet.
    const unlisted = row("old", { ...open, activeMs: undefined });
    expect(at([unlisted, ...rows]).projects).toEqual([["old", "s1", "s2", "s3"]]);
  });

  it("keeps a project in Quiet when you open a session there", () => {
    const old = row("old", { ...open, activeMs: NOW - 3 * RECENT_MS });
    const at = (session: SidebarSession, quietOpen: boolean) =>
      arrangeSidebar({
        projects: [project("p", [session])],
        unread: new Set(),
        quietOpen,
        nowMs: NOW,
      }).quiet.length;
    expect(at(old, true)).toBe(1);
    // Folded away it would hide the open session.
    expect(at(old, false)).toBe(0);
    expect(at({ ...old, status: "run" }, true)).toBe(0);
  });
});

describe("sections and sort", () => {
  const section = (id: string, keys: string[]) => ({ id, name: id, keys });

  it("places a sectioned row in its section, under Now and Pinned", () => {
    const p = project("a", [
      row("s1", { section: "x" }),
      row("s2", { section: "x", status: "run" }),
      row("s3", { section: "x", pinned: true }),
      row("home"),
    ]);
    const out = arrangeSidebar({ projects: [p], unread: new Set(), nowMs: NOW });
    expect(keys(out.now)).toEqual(["s2"]);
    expect(keys(out.pinned)).toEqual(["s3"]);
    expect(keys(out.sectioned)).toEqual(["s1"]);
    expect(out.active[0]?.recent.map((s) => s.key)).toEqual(["home"]);
    expect(
      placementOf(row("q", { section: "x", activeMs: NOW }), new Set(), new Set(), new Map(), NOW),
    ).toBe("section");
  });

  it("groups rows by section in the order they were made, keeping a fresh empty one", () => {
    const p = project("a", []);
    const rows = [
      { session: row("b", { section: "two" }), project: p },
      { session: row("a", { section: "one" }), project: p },
    ];
    const groups = sectionGroups(
      rows,
      [
        section("one", ["/s/a.jsonl"]),
        section("two", ["/s/b.jsonl"]),
        section("new", []),
        section("elsewhere", ["/s/z.jsonl"]),
      ],
      "active",
    );
    expect(groups.map((g) => [g.section.id, keys(g.rows)])).toEqual([
      ["one", ["a"]],
      ["two", ["b"]],
      ["new", []],
    ]);
  });

  it("sorts by creation, falling back to activity, with unsaved rows first", () => {
    const rows = [
      row("old", { createdMs: 1, activeMs: 90 }),
      row("new", { createdMs: 50, activeMs: 10 }),
      row("noCreated", { activeMs: 20 }),
      row("unsaved", { activeMs: undefined, path: null }),
    ];
    expect(sortRows(rows, "created").map((s) => s.key)).toEqual([
      "unsaved",
      "new",
      "noCreated",
      "old",
    ]);
    expect(sortRows(rows, "active").map((s) => s.key)).toEqual([
      "unsaved",
      "old",
      "noCreated",
      "new",
    ]);
  });

  it("orders a project's rows by creation when asked, and keeps that order once shown", () => {
    const p = project("a", [
      row("a", { createdMs: 1 }),
      row("b", { createdMs: 3 }),
      row("c", { createdMs: 2 }),
    ]);
    const [slice] = arrangeSidebar({
      projects: [p],
      unread: new Set(),
      sort: "created",
      nowMs: NOW,
    }).active;
    expect(slice?.recent.map((s) => s.key)).toEqual(["b", "c", "a"]);
    expect(inProjectOrder(p, [...slice!.recent].reverse(), "created").map((s) => s.key)).toEqual([
      "b",
      "c",
      "a",
    ]);
  });

  it("lays every project's own rows out as one list for One list", () => {
    const a = project("a", [
      row("a1", { activeMs: NOW - HOUR * 5 }),
      row("a2", { activeMs: NOW - 4 * RECENT_MS }),
    ]);
    const b = project("b", [row("b1", { activeMs: NOW - HOUR * 4 }), row("pin", { pinned: true })]);
    const out = arrangeSidebar({ projects: [a, b], unread: new Set(), nowMs: NOW });
    const list = oneList(out, "active");
    expect(keys(list)).toEqual(["b1", "a1", "a2"]);
    expect(list[0]?.project).toBe(b);
  });
});
