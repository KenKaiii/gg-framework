import { describe, expect, it } from "vitest";
import { groupProviders, providerGroupOf } from "./provider-groups";

describe("groupProviders", () => {
  it("groups by country in display order and keeps each group's provider order", () => {
    const list = ["deepseek", "anthropic", "openrouter", "moonshot", "sakana", "openai"].map(
      (value) => ({ value }),
    );
    expect(groupProviders(list).map((g) => [g.group.id, g.providers.map((p) => p.value)])).toEqual([
      ["us", ["anthropic", "openai"]],
      ["cn", ["deepseek", "moonshot"]],
      ["jp", ["sakana"]],
      ["gw", ["openrouter"]],
    ]);
  });

  it("puts an unknown provider in Other instead of dropping it", () => {
    expect(providerGroupOf("newlab")).toBe("other");
    expect(["opencode-go", "opencode"].map(providerGroupOf)).toEqual(["gw", "gw"]);
    expect(groupProviders([{ value: "newlab" }]).map((g) => g.group.name)).toEqual(["Other"]);
  });
});
