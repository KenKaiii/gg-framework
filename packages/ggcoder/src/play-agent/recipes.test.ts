import { describe, expect, it } from "vitest";
import { RECIPES, RECIPE_IDS, withRecipe } from "./recipes.js";

describe("Play recipes", () => {
  it("has instructions for every recipe, each asking before risky steps", () => {
    for (const id of RECIPE_IDS) expect(RECIPES[id]).toMatch(/ask before/i);
  });

  it("puts the recipe in front of the job, and leaves a plain job alone", () => {
    expect(withRecipe("Fix the build", "ci")).toBe(`${RECIPES.ci}\n\n---\n\nFix the build`);
    expect(withRecipe("Fix the build")).toBe("Fix the build");
  });
});
