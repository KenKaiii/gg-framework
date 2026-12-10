// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { HEAT_COOL_S, createHeat, isWarm, paintHeat, paintLevels, stepHeat } from "./ascii-heat";

describe("ascii heat", () => {
  it("starts cool, lights cells that grow denser, and cools them back", () => {
    const state = createHeat();
    expect([...stepHeat("░ ", state, 0)]).toEqual([0, 0]);
    // The first cell thickens, the second stays blank.
    expect([...stepHeat("▓ ", state, 0.05)]).toEqual([2, 0]);
    expect(isWarm(state)).toBe(true);
    // Thinning never heats: a cell wearing away just cools.
    expect([...stepHeat("░ ", state, HEAT_COOL_S * 0.6)]).toEqual([1, 0]);
    stepHeat("░ ", state, HEAT_COOL_S);
    expect(isWarm(state)).toBe(false);
  });

  it("lights beads as they grow · → • → ●", () => {
    const state = createHeat();
    stepHeat("·", state, 0);
    expect([...stepHeat("•", state, 0.05)]).toEqual([2]);
    stepHeat("•", state, HEAT_COOL_S);
    expect([...stepHeat("●", state, 0.05)]).toEqual([2]);
  });

  it("paints hot runs as spans and plain runs as text, keeping the frame's text", () => {
    const state = createHeat();
    const el = document.createElement("pre");
    paintHeat(el, "  \n  ", state, 0);
    paintHeat(el, "▓▓\n  ", state, 0.05);
    expect(el.textContent).toBe("▓▓\n  ");
    const hot = el.querySelectorAll(".ah-hot");
    expect(hot).toHaveLength(1);
    expect(hot[0]?.textContent).toBe("▓▓");
  });

  it("paints given levels with the caller's classes", () => {
    const el = document.createElement("pre");
    paintLevels(el, "──ab──", [0, 0, 3, 3, 2, 0], ["", "ah-warm", "ah-hot", "lbl"]);
    expect(el.textContent).toBe("──ab──");
    expect(el.querySelector(".lbl")?.textContent).toBe("ab");
    expect(el.querySelector(".ah-hot")?.textContent).toBe("─");
    expect(el.childNodes).toHaveLength(4);
  });
});
