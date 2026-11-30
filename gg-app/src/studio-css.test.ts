import { describe, expect, it } from "vitest";
import studioCss from "./Studio.css?raw";

function ruleBody(css: string, selector: string): string | undefined {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`, "m").exec(css)?.[1];
}

describe("Studio window", () => {
  // Regression: a narrow window's sidebar sat on the see-through glass, so the
  // chat behind it showed through.
  it("opens a narrow window's sidebar on a solid surface", () => {
    expect(ruleBody(studioCss, ".peek")).toMatch(/background:\s*var\(--glass-solid\)/);
  });
});
