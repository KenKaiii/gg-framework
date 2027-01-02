import { expect, it } from "vitest";
import { promptOutline, rangeStart, visiblePrompt } from "./prompt-outline";
import type { Item } from "./transcript-item";

it("only indexes displayed, sent prompts and never exposes command bodies", () => {
  const items: Item[] = [
    { id: 1, kind: "user", text: "internal", command: true, label: "Checking Git…" },
    { id: 2, kind: "assistant", text: "**Saved.** [DONE:1]\n[ken:happy] hidden" },
    { id: 3, kind: "user", text: "hidden" },
    { id: 4, kind: "user", text: "private", kenSent: true },
    { id: 5, kind: "user", text: "", images: ["data:image"] },
    { id: 6, kind: "user", text: "queued", queued: true },
    { id: 7, kind: "info", text: "system" },
    { id: 8, kind: "user", text: "/review internal", command: true },
    { id: 9, kind: "assistant", text: "a".repeat(10000) },
    {
      id: 10,
      kind: "user",
      text: "Ship it: merge acme/app#9.",
      prAnswer: { url: "https://github.com/acme/app/pull/9", answer: "ship" },
    },
  ];
  const prompts = promptOutline(items, new Set([3]));
  expect(prompts.map((p) => p.label)).toEqual([
    "Checking Git…",
    "Sent to GG Coder",
    "Attached image",
    "/review",
  ]);
  expect(prompts[0].reply).toBe("Saved.");
  expect(prompts[3].reply.length).toBeLessThanOrEqual(125);
});

it("uses the first visible prompt or its predecessor inside a tall reply", () => {
  const rows = [20, 100, 2000].map(
    (y, i) =>
      ({
        getBoundingClientRect: () => ({ top: y, bottom: y + 40 }),
        getAttribute: () => String(i + 1),
      }) as unknown as Element,
  );
  expect(visiblePrompt(rows, 40, 400)).toBe(1);
  expect(visiblePrompt(rows, 75, 400)).toBe(2);
  expect(visiblePrompt(rows, 400, 800)).toBe(2);
  expect(visiblePrompt(rows, 1800, 2100)).toBe(3);
  expect(visiblePrompt(rows, 2150, 2600)).toBe(3);
});

it("slides one bounded range through every prompt", () => {
  for (let i = 0; i < 1000; i++) {
    const start = rangeStart(1000, 14, i);
    expect(i >= start && i < start + 14 && start + 14 <= 1000).toBe(true);
  }
});
