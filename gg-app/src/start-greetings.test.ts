import { expect, it } from "vitest";
import { startGreetings } from "./start-greetings";

it("uses the local clock, including both sides of midnight", () => {
  const at = (hour: number) => startGreetings("chat", new Date(2027, 0, 2, hour));
  expect(at(22)).toEqual(at(4));
  expect(at(0)).toContain("What’s keeping you up, night owl?");
  expect(at(5)).toContain("What’s the plan, early bird?");
  expect(at(8)).toContain("Morning! What’s first?");
  expect(at(12)).toContain("What’s the afternoon project?");
  expect(at(17)).toContain("What’s the plan for tonight?");
  expect(at(21)).not.toContain("What’s keeping you up, night owl?");
});

it("mixes weekday and mode-specific lines without duplicates", () => {
  const all = new Set<string>();
  for (const mode of ["play", "code", "chat", "goal", "motion"] as const) {
    for (let day = 1; day <= 7; day++) {
      for (const hour of [1, 6, 9, 13, 19]) {
        const lines = startGreetings(mode, new Date(2027, 0, day, hour));
        expect(new Set(lines).size).toBe(lines.length);
        for (const line of lines) all.add(line);
      }
    }
  }
  expect(all.size).toBeGreaterThanOrEqual(100);
  const saturday = new Date(2027, 0, 2, 10);
  expect(startGreetings("motion", saturday)).toContain("What’s the opening shot?");
  expect(startGreetings("code", saturday)).not.toContain("What’s the opening shot?");
  expect(startGreetings("chat", saturday)).toContain("A little Saturday experiment?");
});
