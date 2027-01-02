import { describe, expect, it } from "vitest";
import type { Item } from "./transcript-item";
import {
  decodeDuration,
  decodeFrame,
  finalReplies,
  workedLines,
  gapWords,
  markerLayout,
  timeMarkers,
  whenLabel,
} from "./time-marker";

const at = (day: number, h: number, m = 0): number => new Date(2026, 11, day, h, m).getTime();
const NOW = at(3, 15);
const user = (id: number, time?: number): Item => ({ kind: "user", id, text: "hi", at: time });
const reply = (id: number, time?: number): Item => ({
  kind: "assistant",
  id,
  text: "ok",
  at: time,
});

describe("time marker labels", () => {
  it("says the time today, Yesterday, then a date", () => {
    expect(whenLabel(at(3, 9, 41), NOW)).toBe("9:41 AM");
    expect(whenLabel(at(2, 21, 41), NOW)).toBe("Yesterday 9:41 PM");
    expect(whenLabel(at(1, 21, 41), NOW)).toBe("Tue 1 Dec, 9:41 PM");
  });

  it("uses minutes under an hour, hours under a day, then days", () => {
    expect(gapWords(10 * 60_000)).toBe("10 minutes later");
    expect(gapWords(3 * 3_600_000)).toBe("3 hours later");
    expect(gapWords(3_600_000)).toBe("1 hour later");
    expect(gapWords(50 * 3_600_000)).toBe("2 days later");
  });
});

describe("timeMarkers", () => {
  it("marks the start of the conversation", () => {
    const markers = timeMarkers([user(1, at(3, 9, 41)), reply(2, at(3, 9, 42))], NOW);
    expect([...markers]).toEqual([[1, { long: "Started 9:41 AM", short: "9:41 AM" }]]);
  });

  it("keeps gaps but not a false start on a partial transcript", () => {
    const markers = timeMarkers([user(1, at(3, 8)), user(2, at(3, 11))], NOW, true);
    expect(markers.has(1)).toBe(false);
    expect(markers.get(2)?.long).toBe("3 hours later · 11:00 AM");
  });

  it("marks a message sent 2 hours or more after the previous row", () => {
    const markers = timeMarkers(
      [
        user(1, at(3, 8)),
        reply(2, at(3, 8, 18)),
        user(3, at(3, 9)),
        reply(4, at(3, 9, 5)),
        user(5, at(3, 11, 18)),
      ],
      NOW,
    );
    expect(markers.has(3)).toBe(false);
    expect(markers.get(5)?.long).toBe("2 hours later · 11:18 AM");
  });

  it("marks a new calendar day even after a short gap", () => {
    const markers = timeMarkers([user(1, at(2, 23, 50)), user(2, at(3, 0, 5))], NOW);
    expect(markers.get(2)?.long).toBe("15 minutes later · 12:05 AM");
  });

  it("never marks a row without a time, nor calls a later message the start", () => {
    const markers = timeMarkers(
      [user(1), reply(2), user(3, at(3, 12)), user(4), user(5, at(3, 12, 30))],
      NOW,
    );
    expect(markers.size).toBe(0);
  });

  it("measures the gap from the latest timed row, including replies", () => {
    const markers = timeMarkers(
      [user(1, at(3, 8)), reply(2, at(3, 9, 30)), user(3, at(3, 11))],
      NOW,
    );
    expect(markers.has(3)).toBe(false);
  });
});

describe("decodeFrame", () => {
  const label = { long: "3 hours later · 11:18 AM", short: "11:18 AM" };

  it("settles to the words centred between two rules", () => {
    const layout = markerLayout(60, label);
    const { text, levels } = decodeFrame(layout, Infinity);
    expect(text).toHaveLength(60);
    expect(text.startsWith("╶─")).toBe(true);
    expect(text.endsWith("─╴")).toBe(true);
    expect(text).toContain(`  ${label.long}  `);
    expect([...levels].filter((l) => l === 1 || l === 2)).toHaveLength(0);
    expect(levels[text.indexOf("3")]).toBe(3);
  });

  it("gives words set narrower than the rule's cells longer rules", () => {
    const mono = markerLayout(60, label);
    const sans = markerLayout(60, label, (words) => words.length * 0.75);
    expect(sans.text).toBe(label.long);
    expect(sans.nL + sans.nR).toBeGreaterThan(mono.nL + mono.nR);
    expect(Math.abs(sans.nL - sans.nR)).toBeLessThanOrEqual(1);
  });

  it("falls back to just the time when the column is narrow", () => {
    expect(markerLayout(24, label).text).toBe("11:18 AM");
    expect(markerLayout(4, label).cols).toBe(12);
  });

  it("starts blank, heats new ink, and lands by its duration", () => {
    const layout = markerLayout(60, label);
    expect(decodeFrame(layout, 0).text).not.toMatch(/[─╶╴]/);
    const mid = decodeFrame(layout, 400);
    expect([...mid.levels].some((l) => l === 2)).toBe(true);
    expect(decodeFrame(layout, decodeDuration(layout)).text).toBe(
      decodeFrame(layout, Infinity).text,
    );
  });
});

describe("finalReplies", () => {
  it("times only the last reply of each turn", () => {
    const items = [user(1), reply(2), reply(3), reply(4), user(5), reply(6), reply(7)];
    expect([...finalReplies(items, false).keys()]).toEqual([4, 7]);
  });

  it("waits for the live turn to end before timing its last reply", () => {
    const items = [user(1), reply(2), user(3), reply(4), reply(5)];
    expect([...finalReplies(items, true).keys()]).toEqual([2]);
  });

  it("moves the time under a tool block that follows the last reply", () => {
    const tools = (id: number): Item => ({ kind: "tools", id, tools: [] });
    const items = [user(1), tools(2), reply(3, 50), tools(4), user(5), reply(6, 90), tools(7)];
    expect([...finalReplies(items, false)]).toEqual([
      [4, 50],
      [7, 90],
    ]);
  });

  it("times nothing in a turn without a reply", () => {
    expect(finalReplies([user(1), user(2)], false).size).toBe(0);
  });
});

describe("workedLines", () => {
  const bash = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      toolCallId: `c${n}-${i}`,
      name: "bash",
      args: { command: "ls" },
      status: "done" as const,
    }));
  it("puts the turn's time and all its tools under its final reply", () => {
    const items: Item[] = [
      user(1),
      { kind: "tools", id: 2, tools: bash(2), endedAt: 5 },
      reply(3),
      { kind: "tools", id: 4, tools: bash(3), endedAt: 5, turnMs: 78_000 },
      reply(5),
    ];
    expect([...workedLines(items, finalReplies(items, false))]).toEqual([
      [5, "Worked for 1m 18s · ran 5 commands"],
    ]);
  });

  it("leaves a turn that ends on its tool block, or is still running, without one", () => {
    const items: Item[] = [
      user(1),
      reply(2),
      { kind: "tools", id: 3, tools: bash(1), endedAt: 5, turnMs: 4_000 },
    ];
    expect(workedLines(items, finalReplies(items, false)).size).toBe(0);
    const live: Item[] = [user(1), { kind: "tools", id: 2, tools: bash(1) }, reply(3)];
    expect(workedLines(live, finalReplies(live, true)).size).toBe(0);
  });
});
