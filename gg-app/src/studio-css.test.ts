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

  // Regression: "You have a new question" sat on the Studio key, a see-through
  // wash, and was hard to read over the conversation.
  it("floats the transcript's jump controls on a solid surface", () => {
    const body = ruleBody(studioCss, ".transcript-new-pill,\n.transcript-to-bottom");
    expect(body).toMatch(/--float-fill:\s*var\(--panel-solid\)/);
    expect(body).toMatch(/background:\s*var\(--float-fill\)/);
  });

  // Regression: at narrow widths a picker's buttons spilled back over its search.
  it("keeps a head row's buttons from being squeezed, and lets its search give way", () => {
    expect(ruleBody(studioCss, ":is(.head-trail, .wtrail) > .picker-head-actions")).toMatch(
      /flex:\s*none/,
    );
    expect(ruleBody(studioCss, ".head-trail,\n.wtrail")).toMatch(/min-width:\s*0/);
    expect(ruleBody(studioCss, ".studio-win .picker-search")).toMatch(/min-width:\s*96px/);
  });
});
