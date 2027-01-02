// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { FixAllGroup, FixAllState } from "./agent";
import { FixesPanel } from "./FixesPanel";
import {
  findingWhere,
  fixAllBoxLines,
  fixAllLook,
  fixAllProgress,
  fixAllTally,
  needsYouRows,
  sweepCells,
} from "./fix-all";

vi.mock("@tauri-apps/api/webviewWindow", () => ({
  getCurrentWebviewWindow: () => ({ label: "main", setTitle: vi.fn() }),
}));

afterEach(cleanup);

const group = (
  id: string,
  title: string,
  phase: FixAllGroup["phase"] = "correct",
): FixAllGroup => ({
  id,
  phase,
  title,
  findings: [
    {
      featureId: "core",
      actionId: id,
      kind: "errors",
      label: title,
      subject: "a.ts",
      files: ["src/a.ts"],
    },
  ],
});

const RUNNING: FixAllState = {
  status: "running",
  step: "fixing",
  reason: null,
  branch: "gg/fix-all-20261202-0905",
  phase: "correct",
  index: 3,
  total: 5,
  current: group("errors:c", "Handle errors in c.ts"),
  done: [{ group: group("unused:a", "Remove unused exports in a.ts", "clear"), commit: "abc1234" }],
  setAside: [
    { group: group("race:b", "Fix the startup race in b.ts"), reason: "needs a product call" },
  ],
  needsYou: [
    {
      featureId: "core",
      actionId: "todo:t",
      kind: "todo",
      label: "Finish the TODO in t.ts",
      subject: "t.ts",
      files: ["src/t.ts"],
    },
  ],
  next: [group("copied:d", "Merge the copies of d()", "consolidate")],
  discard: [],
  startedAt: "2026-12-02T09:05:00.000Z",
  updatedAt: "2026-12-02T09:10:00.000Z",
  preview: null,
};

/**
 * The drawn box's lines, as text; the working mark (a canvas) reads as its two cells, "◌ ". A look
 * row draws its sides beside its cells, so they're put back.
 */
const boxLines = (root: HTMLElement) =>
  [...root.querySelectorAll(".fixes-box-line")].map((l) => {
    const text = [...l.childNodes]
      .map((n) => {
        if (!(n instanceof HTMLElement) || !n.classList.contains("fm-g")) return n.textContent;
        return n.querySelector('[data-icon="chat-dots"]') ? "… " : "◌ ";
      })
      .join("");
    return l.closest(".fixes-look-in") ? `│${text}│` : text;
  });

function open(state: FixAllState, onOpen?: (worktree: string, sessionPath: string | null) => void) {
  const onControl = vi.fn(async () => null as string | null);
  const onClose = vi.fn();
  render(<FixesPanel state={state} onControl={onControl} onClose={onClose} onOpen={onOpen} />);
  return { onControl, onClose };
}

describe("FixesPanel", () => {
  it("draws the run as the confirm's box: count, the fix in hand, fixed, set aside, left for you", () => {
    open(RUNNING);
    const dialog = screen.getByRole("dialog", { name: "Fixes" });
    const lines = boxLines(dialog);
    expect(new Set(lines.map((l) => l.length)).size).toBe(1);
    expect(lines[0]).toMatch(/^┌─ Fix all ─+┐$/);
    expect(lines.find((l) => l.includes("2/5"))).toMatch(/━+─+ {2}2\/5 {2}│$/);
    expect(lines.some((l) => l.includes("▸  Handle errors in c.ts"))).toBe(true);
    expect(lines.some((l) => l.includes("correctness · fix 3 of 5"))).toBe(true);
    expect(lines.some((l) => /✓ {2}1 fixed/.test(l))).toBe(true);
    expect(lines.some((l) => /× {2}1 set aside/.test(l))).toBe(true);
    expect(lines.some((l) => /… {2}1 left for you/.test(l))).toBe(true);
    expect(lines[lines.length - 1]).toMatch(/^└─ fixing ─+ gg\/fix-all-20261202-0905 ─┘$/);
    // It's working: the turning mark, what it's doing, and a clock.
    expect(lines.find((l) => l.includes("◌"))).toMatch(/^│ {2}◌ {3}fixing +\d+[smh][\dms ]* {2}│$/);
    // Screen readers get it in words; why a fix was set aside is a row in the box.
    expect(within(dialog).getByRole("status").textContent).toBe(
      "Fix 3 of 5, correctness on gg/fix-all-20261202-0905: Handle errors in c.ts.",
    );
    expect(lines.some((l) => /^├─ needs a look ─+┤$/.test(l))).toBe(true);
    const look = within(dialog).getByRole("list", { name: "Needs a look" });
    expect(within(look).getByRole("button", { expanded: false }).textContent).toMatch(
      /Set aside: Fix the startup race in b\.ts · a\.ts\. needs a product call/,
    );
    // No lists of everything: done and next are counts only.
    expect(within(dialog).queryByText(/abc1234/)).toBeNull();
    expect(within(dialog).queryByText(/Merge the copies/)).toBeNull();
  });

  it("unfolds a row's reason to two lines inside the box, and shows the rest on request", async () => {
    const long = "This needs a decision about the product that only you can make, ".repeat(2);
    open({
      ...RUNNING,
      setAside: Array.from({ length: 6 }, (_, i) => ({
        group: group(`race:${i}`, `Fix the race in r${i}.ts`),
        reason: i === 5 ? long : "needs a product call",
      })),
    });
    const dialog = screen.getByRole("dialog", { name: "Fixes" });
    const look = within(dialog).getByRole("list", { name: "Needs a look" });
    const rows = within(look).getAllByRole("button");
    expect(rows).toHaveLength(4);
    const width = boxLines(dialog)[0]!.length;
    const tall = boxLines(dialog).length;
    fireEvent.click(rows[0]!);
    expect(rows[0]!.getAttribute("aria-expanded")).toBe("true");
    const lines = boxLines(dialog);
    // Never more than two lines: the rest of a long reason is for screen readers.
    expect(lines.length).toBe(tall + 1);
    expect(new Set(lines.map((l) => l.length))).toEqual(new Set([width]));
    const at = lines.findIndex((l) => /^│ {5}This needs a decision about the product +│$/.test(l));
    expect(lines[at + 1]).toMatch(/^│ {5}that only you can make, This needs a… +│$/);
    expect(rows[0]!.textContent).toContain(long.trim());
    fireEvent.click(within(dialog).getByRole("button", { name: "Show all 6" }));
    expect(within(look).getAllByRole("button")).toHaveLength(6);
    await waitFor(() =>
      expect(document.activeElement).toBe(within(look).getAllByRole("button")[4]),
    );
  });

  it("shows only what it's doing before the branch exists", () => {
    open({
      ...RUNNING,
      step: "checking",
      activity: { label: "check 1 of 2 · pnpm test", since: new Date().toISOString() },
      branch: null,
      index: 0,
      total: 0,
      current: null,
      done: [],
      setAside: [],
      needsYou: [],
    });
    const lines = boxLines(screen.getByRole("dialog", { name: "Fixes" }));
    expect(new Set(lines.map((l) => l.length)).size).toBe(1);
    // No count yet: the wire sweeps, and the working line says what and how long.
    expect(lines.some((l) => /^│ {2}[━─]{44} {2}│$/.test(l) && l.includes("━"))).toBe(true);
    expect(lines.find((l) => l.includes("◌"))).toMatch(/◌ {3}check 1 of 2 · pnpm test +\d+s {2}│$/);
    expect(lines.some((l) => l.includes("/"))).toBe(false);
    expect(lines[lines.length - 1]).toMatch(/^└─+┘$/);
    expect(screen.queryByRole("button", { name: "Pause" })).toBeNull();
    expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy();
  });

  it("says which checks it left out and what it left for you", () => {
    const unchecked =
      "`cargo fmt --check (in src-tauri)` already fails before any fix, so it isn't run.";
    open({ ...RUNNING, unchecked });
    expect(screen.getByText(unchecked)).toBeTruthy();
  });

  it("pauses and stops a running run", async () => {
    const { onControl } = open(RUNNING);
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    await waitFor(() => expect(onControl).toHaveBeenCalledWith("pause", undefined));
    // The keys stay disabled until the pause settles; a click before then is lost.
    const stop = screen.getByRole("button", { name: "Stop" }) as HTMLButtonElement;
    await waitFor(() => expect(stop.disabled).toBe(false));
    fireEvent.click(stop);
    await waitFor(() => expect(onControl).toHaveBeenCalledWith("stop", undefined));
  });

  it("shows Pausing… once a pause was asked for", () => {
    open({ ...RUNNING, reason: "Pausing…" });
    const pausing = screen.getByRole("button", { name: "Pausing…" }) as HTMLButtonElement;
    expect(pausing.disabled).toBe(true);
  });

  it("continues to restructuring only through its own key", async () => {
    const { onControl } = open({ ...RUNNING, status: "gate", step: null, current: null });
    fireEvent.click(screen.getByRole("button", { name: "Continue to restructuring" }));
    await waitFor(() =>
      expect(onControl).toHaveBeenCalledWith("resume", { confirmRestructure: true }),
    );
    expect(screen.queryByRole("button", { name: "Pause" })).toBeNull();
  });

  it("lists the files a resume will discard before offering Resume", async () => {
    const { onControl } = open({
      ...RUNNING,
      status: "interrupted",
      step: null,
      discard: ["src/a.ts", "src/new/b.ts"],
    });
    expect(screen.getByText(/discarding these 2 files/)).toBeTruthy();
    const files = screen.getByRole("list", { name: "Files Resume will discard" });
    expect(
      within(files)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["src/a.ts", "src/new/b.ts"]);
    fireEvent.click(screen.getByRole("button", { name: "Resume" }));
    await waitFor(() => expect(onControl).toHaveBeenCalledWith("resume", undefined));
  });

  it("shows a refusal and dismisses a finished run", async () => {
    const paused = open({ ...RUNNING, status: "paused", step: null, reason: "Paused." });
    paused.onControl.mockResolvedValueOnce("The checkout is on main, not the run's branch.");
    fireEvent.click(screen.getByRole("button", { name: "Resume" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/not the run's branch/);
    cleanup();

    const done = open({ ...RUNNING, status: "done", step: null, current: null, next: [] });
    expect(screen.getByText(/Finished: 1 fixed · 1 set aside · 1 needs you/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    await waitFor(() => expect(done.onClose).toHaveBeenCalled());
    expect(done.onControl).toHaveBeenCalledWith("stop", undefined);
  });

  it("opens the run's own session to watch it, when it has one", () => {
    const onOpen = vi.fn();
    const at = { worktree: "/wt/gg-fix-all-x", sessionPath: "/wt/gg-fix-all-x/s.jsonl" };
    const { onClose } = open({ ...RUNNING, ...at }, onOpen);
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(onOpen).toHaveBeenCalledWith(at.worktree, at.sessionPath);
    expect(onClose).toHaveBeenCalled();
    cleanup();
    // No live session (interrupted), or already in this window: no Open.
    open({ ...RUNNING, status: "interrupted", worktree: at.worktree, sessionPath: null }, onOpen);
    expect(screen.queryByRole("button", { name: "Open" })).toBeNull();
    cleanup();
    open({ ...RUNNING, ...at });
    expect(screen.queryByRole("button", { name: "Open" })).toBeNull();
  });

  it("is a labelled dialog with native buttons, closed with Escape", () => {
    const { onClose } = open(RUNNING);
    const dialog = screen.getByRole("dialog", { name: "Fixes" });
    for (const b of within(dialog).getAllByRole("button")) {
      expect(b.tagName).toBe("BUTTON");
      expect(b.getAttribute("type")).toBe("button");
    }
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });
});

describe("findingWhere", () => {
  const f = (files: string[]) => ({
    featureId: "ui",
    actionId: "lightmode:ui",
    kind: "lightmode" as const,
    label: "Check these colours in light mode",
    subject: "3 fixed colours",
    files,
  });
  it("names the first file, counts the rest, and falls back to the subject", () => {
    expect(findingWhere(f(["src/Deck.css"]))).toBe("Deck.css");
    expect(findingWhere(f(["src/Deck.css", "src/App.css", "src/Map.css"]))).toBe("Deck.css +2");
    expect(findingWhere(f(["src/styles/"]))).toBe("styles/");
    expect(findingWhere(f([]))).toBe("3 fixed colours");
  });
});

describe("needsYouRows", () => {
  const f = (actionId: string, label: string, files: string[]) => ({
    featureId: actionId,
    actionId,
    kind: "lightmode" as const,
    label,
    subject: "s",
    files,
  });
  it("folds look-alike findings into one row and keeps a lone one's file", () => {
    const rows = needsYouRows([
      f("lightmode:a", "Check these colours in light mode", ["src/App.css"]),
      f("todo:t", "Clear 4 TODOs in t.ts", ["src/t.ts"]),
      f("lightmode:b", "Check these colours in light mode", ["src/Deck.css", "src/App.css"]),
    ]);
    expect(rows.map((r) => [r.label, r.meta])).toEqual([
      ["Check these colours in light mode", "×2"],
      ["Clear 4 TODOs in t.ts", "t.ts"],
    ]);
    expect(rows[0].files).toEqual(["src/App.css", "src/Deck.css"]);
  });
});

describe("fixAllTally", () => {
  const text = (lines: ReturnType<typeof fixAllTally>) =>
    lines.map((l) => l.map((s) => s.text).join(""));
  it("keeps every line the box's width, with big counts and none left for you", () => {
    const lines = text(
      fixAllTally({
        fixable: 12_345,
        phases: { clear: 0, safety: 1, correct: 12_000, consolidate: 44, restructure: 300 },
        needsYou: [],
        branch: "gg/fix-all-20261202-0905-2",
      }),
    );
    expect(new Set(lines.map((l) => l.length)).size).toBe(1);
    expect(lines.some((l) => l.includes("left for you"))).toBe(false);
    expect(lines.find((l) => l.includes("correctness"))).toMatch(/━{20} {2}│$/);
    expect(lines.find((l) => l.includes("clear out"))).not.toContain("━");
    expect(lines.find((l) => l.includes("safety net"))).toContain("━─");
  });
});

describe("fixAllProgress", () => {
  it("keeps every line the box's width for every status and a long title and branch", () => {
    const base: FixAllState = {
      status: "running",
      step: "committing",
      reason: null,
      branch: "gg/fix-all-20261202-0905-a-very-long-branch-name-indeed",
      phase: "restructure",
      index: 120,
      total: 1200,
      current: group(
        "split:x",
        "Split a very long file name that goes on and on and on.ts",
        "restructure",
      ),
      done: [],
      setAside: [],
      needsYou: [],
      next: [],
      discard: [],
      startedAt: null,
      updatedAt: null,
      preview: null,
    };
    const long = "a reason that goes on and on, ".repeat(9);
    for (const status of ["running", "paused", "gate", "interrupted", "done", "stopped"] as const) {
      for (const aside of [[], [{ group: base.current!, reason: long }]]) {
        const state = {
          ...base,
          status,
          setAside: aside,
          activity: { label: "a very long activity label ".repeat(4), since: "" },
        };
        const parts = fixAllProgress(
          state,
          { t: 3.3, elapsed: () => "1m 42s" },
          { open: new Set(fixAllLook(state)?.rows.map((r) => r.key)) },
        );
        const lines = fixAllBoxLines(parts).map((l) => l.map((s) => s.text).join(""));
        expect(new Set(lines.map((l) => l.length)).size, status).toBe(1);
      }
    }
  });
});

describe("fixAllLook", () => {
  const a11y = (i: number): FixAllGroup => ({
    ...group(`a11y:f${i}`, "Fix for keyboard and screen readers"),
    findings: [
      {
        featureId: `f${i}`,
        actionId: `a11y:f${i}`,
        kind: "a11y",
        label: "Fix for keyboard and screen readers",
        subject: "1 hidden focus ring",
        files: [`src/f${i}/style${i}.css`],
      },
    ],
  });
  const text = (l: readonly { text: string }[]): string => l.map((s) => s.text).join("");
  // The yaatuber run: 7 set aside, 3 kept while the map still flags them.
  const RUN: FixAllState = {
    ...RUNNING,
    status: "done",
    setAside: Array.from({ length: 7 }, (_, i) => ({
      group: a11y(i),
      reason: `The checks still failed after a retry (\`pnpm test\`).\n\nFAIL ${i}`,
    })),
    done: [
      ...RUNNING.done,
      ...Array.from({ length: 3 }, (_, i) => ({
        group: {
          ...group(`unused:u${i}`, `Remove unused exports in u${i}.ts`),
          findings: [{ ...group("x", "x").findings[0]!, files: [`src/u${i}.ts`] }],
        },
        commit: `c${i}`,
        note: "The map still flags it.",
      })),
    ],
  };

  it("lists set-aside fixes, then kept ones the map still flags, newest first, four at a time", () => {
    const look = fixAllLook(RUN)!;
    expect(text(look.head[0]!)).toMatch(/^├─ needs a look ─+┤$/);
    expect(look.rows.map((r) => r.key)).toEqual([
      "aside:a11y:f6:6",
      "aside:a11y:f5:5",
      "aside:a11y:f4:4",
      "aside:a11y:f3:3",
    ]);
    expect(look.more?.count).toBe(10);
    expect(look.more!.lines.map(text)).toEqual([
      expect.stringMatching(/^│ +│$/),
      expect.stringMatching(/^│ {5}show all 10 +│$/),
    ]);
    const all = fixAllLook(RUN, { all: true })!;
    expect(all.more).toBeNull();
    expect(all.rows.map((r) => r.mark).join("")).toBe("×××××××✓✓✓");
    expect(all.rows[7]).toMatchObject({
      title: "Remove unused exports in u2.ts",
      reason: "The map still flags it.",
    });
  });

  it("names the file when the title doesn't, and fits the reason to a line until opened", () => {
    const row = fixAllLook(RUN)!.rows[0]!;
    // Six rows titled alike tell apart by their file; the command output stays out.
    expect(row.title).toBe("Fix for keyboard and screen readers · style6.css");
    expect(row.reason).toBe("The checks still failed after a retry (pnpm test).");
    expect(row.lines.map(text)).toEqual([
      expect.stringMatching(/^│ {2}× {2}Fix for keyboard and screen readers · st… {2}│$/),
      expect.stringMatching(/^│ {5}The checks still failed after a retry… +│$/),
    ]);
    const open = fixAllLook(RUN, { open: new Set([row.key]) })!.rows[0]!;
    expect(open.open).toBe(true);
    expect(open.lines.map(text).slice(1)).toEqual([
      expect.stringMatching(/^│ {5}The checks still failed after a retry +│$/),
      expect.stringMatching(/^│ {5}\(pnpm test\)\. +│$/),
    ]);
    // A title that names its file keeps as it is.
    expect(fixAllLook(RUN, { all: true })!.rows[9]!.title).toBe("Remove unused exports in u0.ts");
  });

  it("has nothing to show when nothing was set aside or kept flagged", () => {
    expect(fixAllLook({ ...RUNNING, setAside: [] })).toBeNull();
  });
});

describe("sweepCells", () => {
  const text = (t: number | null) =>
    sweepCells(40, t)
      .map((s) => s.text)
      .join("");
  it("fills the wire exactly, with a warm head that moves, and stands still without motion", () => {
    for (const t of [0, 0.4, 1.1, 7.9]) expect(text(t)).toHaveLength(40);
    expect(sweepCells(40, 0.5).some((s) => s.ink === "heat")).toBe(true);
    expect(text(0.5)).not.toBe(text(1));
    expect(text(null)).toBe(text(null));
    expect(text(null)).toContain("━");
  });
});
