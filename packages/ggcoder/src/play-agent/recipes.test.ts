import { describe, expect, it } from "vitest";
import { RECIPES, RECIPE_IDS, withRecipe } from "./recipes.js";

describe("Play recipes", () => {
  it("asks before steps GG Coder doesn't stop itself, and never asks twice about a push", () => {
    for (const id of ["pr", "release", "deps", "issues"] as const) {
      expect(RECIPES[id]).toMatch(/ask before/i);
    }
    for (const id of RECIPE_IDS) expect(RECIPES[id]).not.toMatch(/ask before[^.]*push/i);
    for (const id of ["ci", "pr", "release"] as const) {
      expect(RECIPES[id]).toMatch(/GG Coder asks the user[^.]*push/);
    }
  });

  it("puts the recipe in front of the job, and leaves a plain job alone", () => {
    expect(withRecipe("Fix the build", "ci")).toBe(`${RECIPES.ci}\n\n---\n\nFix the build`);
    expect(withRecipe("Fix the build")).toBe("Fix the build");
  });
});
