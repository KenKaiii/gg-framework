import { describe, expect, it } from "vitest";
import studioCss from "./Studio.css?raw";
import previewCss from "./AppPreview.css?raw";
import appCss from "./App.css?raw";

function ruleBody(css: string, selector: string): string | undefined {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`, "m").exec(css)?.[1];
}

describe("Studio window", () => {
  // Regression: the chip bar's enter grew to its measured height plus 12px,
  // but its padding is 15px here, so it snapped the last 3px as it ended.
  it("grows a composer chip bar to exactly its own height", () => {
    expect(appCss).toMatch(/max-height:\s*calc\(var\(--pin-h, 160px\) \+ var\(--bar-pad-y\)\)/);
    const bar = ruleBody(studioCss, ".attach-bar") ?? "";
    expect(bar).toMatch(/padding:\s*var\(--space-6\) var\(--space-6\) 3px 3px/);
    expect(bar).toMatch(/--bar-pad-y:\s*calc\(var\(--space-6\) \+ 3px\)/);
  });

  // Regression: images side by side stretched to the tallest, so a short
  // picture sat in an outline as tall as its neighbour's.
  it("sizes each image card to its own picture", () => {
    expect(ruleBody(appCss, ".img-grid") ?? "").toMatch(/align-items:\s*flex-start/);
  });

  // Regression: a long command in the starting log widened the empty pane's
  // grid column, shoving the title, progress bar and log off to the right.
  it("keeps the empty preview's column to the pane's width", () => {
    expect(ruleBody(previewCss, ".pv-blank") ?? "").toMatch(
      /grid-template-columns:\s*minmax\(0, 1fr\)/,
    );
  });

  // Regression: the preview's page area drew its own rounded card inside the
  // panel's, a container within a container.
  it("gives the preview one surface: the page area has no card of its own", () => {
    const stage = ruleBody(previewCss, ".pv-stage") ?? "";
    expect(stage).not.toMatch(/background|border-radius|margin/);
    expect(previewCss.match(/^\.pv \{/gm)).toHaveLength(1);
  });

  // Regression: a narrow window's sidebar sat on the see-through glass, so the
  // chat behind it showed through.
  it("opens a narrow window's sidebar on a solid surface", () => {
    // Solid, so the chat can't show through on macOS; the window's own grey, so it reads as part of it.
    expect(ruleBody(studioCss, ".peek")).toMatch(/background:\s*var\(--panel-solid\)/);
  });

  // Regression: "You have a new question" sat on the Studio key, a see-through
  // wash, and was hard to read over the conversation.
  it("floats the transcript's jump controls on a solid surface", () => {
    const body = ruleBody(studioCss, ".transcript-new-pill,\n.transcript-to-bottom");
    expect(body).toMatch(/--float-fill:\s*var\(--panel-solid\)/);
    expect(body).toMatch(/background:\s*var\(--float-fill\)/);
  });

  // Regression: the dust rule's `position: relative` would pull floating controls out of place.
  it("keeps floating controls floating once they take the dust fill", () => {
    expect(
      ruleBody(studioCss, ".studio :is(.transcript-new-pill, .transcript-to-bottom, .img-save)"),
    ).toMatch(/position:\s*absolute/);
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

describe("plan review crew", () => {
  // Regression: the crew sat flush under the plan, with no room above it.
  it("leaves the chat lane's headroom above the critters", () => {
    expect(ruleBody(studioCss, ".lane-inner")).toMatch(/padding-top:\s*var\(--space-10\)/);
    expect(ruleBody(studioCss, ".plan-review-lane")).toMatch(/padding-top:\s*var\(--space-10\)/);
  });
});

describe("answered ask_user bubble", () => {
  // Regression: answered questions had no margin, so two in a row touched.
  it("spaces an answered question like any other user message", () => {
    const userMargin = /margin:\s*calc\(var\(--space-12\) \+ var\(--space-5\)\) 0 var\(--space-8\)/;
    expect(ruleBody(appCss, ".user-msg")).toMatch(userMargin);
    expect(ruleBody(appCss, ".ask-band.is-done")).toMatch(userMargin);
  });
});
