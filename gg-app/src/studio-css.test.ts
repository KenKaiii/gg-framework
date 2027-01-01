import { describe, expect, it } from "vitest";
import studioCss from "./Studio.css?raw";
import sidePanelCss from "./SidePanel.css?raw";
import previewCss from "./AppPreview.css?raw";
import appCss from "./App.css?raw";
import outlineCss from "./PromptOutline.css?raw";
import playCss from "./Play.css?raw";
import appSource from "./App.tsx?raw";

function ruleBody(css: string, selector: string): string | undefined {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`, "m").exec(css)?.[1];
}

describe("Studio window", () => {
  it("keeps recent rows the same height when the session starts working", () => {
    expect(ruleBody(studioCss, ".srow-recent")).toContain("flex-direction: column");
    expect(ruleBody(studioCss, '.srow-recent[data-state="run"]')).toBeUndefined();
    expect(ruleBody(studioCss, ".srow:has(.srow-caption)")).toBeUndefined();
  });

  it("aligns MCP errors with the server name and wraps long diagnostics", () => {
    const notes = ruleBody(studioCss, ".mcp-notes");
    expect(notes).toContain("flex-direction: column");
    expect(notes).not.toMatch(/padding|margin/);
    expect(ruleBody(appCss, ".mcp-notes")).toBeUndefined();
    expect(ruleBody(studioCss, ".cs-txt:has(.mcp-notes)")).toContain("overflow-wrap: anywhere");
  });

  // Regression: dialogs on macOS were the opaque glass's panel grey, darker and
  // cooler than the see-through panels around them.
  it("gives macOS dark its own solid panel, read off its lighter glass", () => {
    expect(appCss).toMatch(/--panel-solid:\s*#27282b/);
    expect(ruleBody(studioCss, ':root.platform-macos:not([data-theme="light"])')).toMatch(
      /--panel-solid:\s*#2d2d2f/,
    );
    expect(ruleBody(studioCss, ".modal")).toMatch(/background:\s*var\(--panel-solid\)/);
  });

  // Regression: the title's folder button clipped its critter, which draws past its box.
  it("lets the title's critter draw past its button", () => {
    expect(appSource).toContain('className="sub head-link"');
    expect(ruleBody(studioCss, ".studio-win[data-workspace] .head-link")).not.toMatch(/overflow/);
    expect(ruleBody(studioCss, ".head-folder")).toMatch(/overflow:\s*hidden/);
  });

  // Regression: Play's coders were the captain's size, not Code's session rows.
  it("sizes and insets a Play coder exactly as Code's session row and critter", () => {
    const coder = ruleBody(playCss, ".play-coder") ?? "";
    // .srow's geometry is split over several `.srow {` rules; read them all.
    const srow = [...studioCss.matchAll(/^\.srow \{([^}]*)\}/gm)].map((m) => m[1]).join("");
    for (const prop of ["margin", "padding"]) {
      const want = new RegExp(`${prop}:\\s*([^;]+);`).exec(srow)?.[1];
      expect(want).toBeTruthy();
      expect(coder).toContain(`${prop}: ${want};`);
    }
    expect(coder).toMatch(/height:\s*30px/);
    expect(ruleBody(studioCss, ".proj-critter")).toMatch(/width:\s*20px/);
    expect(ruleBody(playCss, ".play-coder .play-av")).toMatch(/width:\s*20px;\s*height:\s*20px/);
  });

  // Regression: the chip bar's enter grew to its measured height plus 12px,
  // but its padding is 15px here, so it snapped the last 3px as it ended.
  it("grows a composer chip bar to exactly its own height", () => {
    expect(appCss).toMatch(/max-height:\s*calc\(var\(--pin-h, 160px\) \+ var\(--bar-pad-y\)\)/);
    const bar = ruleBody(studioCss, ".attach-bar") ?? "";
    expect(bar).toMatch(/padding:\s*var\(--space-6\) var\(--space-6\) 3px 3px/);
    expect(bar).toMatch(/--bar-pad-y:\s*calc\(var\(--space-6\) \+ 3px\)/);
  });

  it("bounds the new session to the viewport even when its dock grows", () => {
    const page = ruleBody(studioCss, ".transcript > .home2");
    expect(page).toMatch(/^\s*height:\s*100%/m);
    expect(page).toMatch(/overflow:\s*clip/);
    expect(page).toContain("padding-bottom: var(--dock-h, 0px)");
    expect(ruleBody(studioCss, ".studio-main .transcript:has(> .home2)")).toContain(
      "padding-bottom: 0",
    );
  });

  it("keeps a full lane between time markers and images, queued or sent", () => {
    expect(ruleBody(studioCss, ".user-turn:has(.user-img-row) > .time-mark")).toMatch(
      /margin-bottom:\s*var\(--turn-lane\)/,
    );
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

  it("keeps the chat scrollbar between the title frost and the live dock frost", () => {
    const bar = ".studio-main .transcript::-webkit-scrollbar";
    const track = ruleBody(studioCss, `${bar}-track:vertical`);
    expect(track).toContain("margin-top: calc(var(--panel-head-height) + var(--space-12))");
    expect(track).toContain("margin-bottom: calc(var(--dock-h, 0px) + var(--dock-rise))");
    expect(ruleBody(studioCss, ".studio-main")).toContain("--dock-rise: var(--space-12)");
    expect(ruleBody(studioCss, ".studio-main:has(> .dock > .lane:not(.closed))")).toContain(
      "--dock-rise: calc(var(--space-12) * 2)",
    );
    expect(ruleBody(studioCss, `${bar}-thumb:vertical`)).toContain("var(--text-dim)");
  });

  it("insets Search from the rail and keeps the focus edge inside the field", () => {
    const selector = ".studio-win[data-workspace] .side-search";
    const field = ruleBody(studioCss, selector);
    expect(field).toContain("margin-inline: var(--space-4)");
    expect(field).toContain("border-radius: var(--radius-pill)");
    const focus = ruleBody(studioCss, `${selector}:focus-within`);
    expect(focus).toContain("outline: 1px solid var(--border-strong)");
    expect(focus).toContain("outline-offset: -1px");
  });

  it("keeps sidebar rows the same width across modes without disabling scrolling", () => {
    const list = ":is(.slist, .play-side) > .side-scroll";
    expect(ruleBody(studioCss, ".side-scroll")).toMatch(/overflow-y:\s*auto/);
    expect(ruleBody(studioCss, list)).toMatch(/scrollbar-width:\s*none/);
    expect(ruleBody(studioCss, `${list}::-webkit-scrollbar`)).toMatch(/display:\s*none/);
  });

  it("keeps the changed-file count visible on Commit in the header and Git pane", () => {
    expect(ruleBody(sidePanelCss, ".studio-win[data-workspace] .git-ship .well")).toContain(
      "color: inherit",
    );
    expect(sidePanelCss).not.toMatch(/\.git-ship \.well\s*\{[^}]*display:\s*none/);
  });

  it("shares the compact Git key's size across the title row and Changes", () => {
    const slot = ruleBody(studioCss, ".studio-win[data-workspace] :is(.git-ship, .git-open)");
    expect(
      ruleBody(
        studioCss,
        ".studio-win[data-workspace] :is(#play-projects-key, .git-ship, .git-open)",
      ),
    ).toContain("height: var(--head-key-size)");
    expect(slot).toContain("font-size: var(--fs-sm)");
    expect(
      ruleBody(sidePanelCss, ".studio-win[data-workspace] .git-pane .git-ship"),
    ).toBeUndefined();
    expect(slot).toContain("min-width: 84px");
    expect(slot).toContain("padding-inline: var(--space-3)");
    expect(slot).toContain("gap: var(--space-2)");
  });

  it("keeps the Settings gaps and insets owned by the column, not the floating tab layout", () => {
    const page = ruleBody(studioCss, ".cs-col .settings-page");
    expect(page).toContain("gap: 0");
    expect(page).toContain("padding: 0");
    expect(ruleBody(studioCss, ".cs-row:has(.cs-thumbs)")).toContain("flex-wrap: wrap");
    expect(ruleBody(studioCss, ".cs-row:has(.cs-thumbs) .cs-txt")).toContain("flex-basis: 18em");
  });

  it("hides a narrow title for both clean and dirty projects", () => {
    expect(studioCss).toMatch(
      /@container studio-head \(max-width: 340px\) \{\s*\.wtitle:has\(\+ \.wtrail :is\(\.git-ship, \.git-open\)\) \{\s*display: none;/,
    );
  });

  it("keeps the Proof card's measure, contrast and link target", () => {
    const cards = ".proof-card";
    expect(ruleBody(studioCss, cards)).toContain("max-width: 36em");
    expect(ruleBody(studioCss, `${cards} .chat-card-head`)).toContain("color: var(--text-muted)");
    expect(ruleBody(studioCss, `${cards} .chat-card-link`)).toContain(
      "min-height: var(--space-12)",
    );
    expect(ruleBody(studioCss, `${cards} .chat-card-state`)).toContain(
      "min-height: var(--space-12)",
    );
  });

  it("reserves the same inline lane for pending, actionable and settled PRs", () => {
    expect(ruleBody(studioCss, ".pr-card")).toContain("color: var(--text-muted)");
    expect(ruleBody(studioCss, ".pr-line,\n.pr-summary")).toContain("min-height: var(--turn-lane)");
    expect(studioCss).toContain("grid-template-rows: repeat(2, var(--turn-lane))");
  });

  it("joins the branch keys without shrinking either hit target", () => {
    expect(ruleBody(studioCss, ".key-group.branch-return")).toContain("gap: 1px");
    expect(ruleBody(studioCss, ".branch-return > .btn")).toContain("min-height: var(--space-12)");
    expect(ruleBody(studioCss, ".branch-return .ui-icon")).toContain("flex: none");
    expect(ruleBody(studioCss, ".branch-return > .btn:last-child")).toContain(
      "width: var(--space-12)",
    );
  });

  it("keeps the GitHub link visible beside a long repository name", () => {
    const ref = ruleBody(studioCss, ".pr-card .pr-ref");
    expect(ref).toContain("min-height: var(--space-12)");
    expect(ref).toContain("flex: none");
    expect(ref).toContain("min-width: 0");
    expect(ref).toContain("max-width: 40%");
    expect(ruleBody(studioCss, ".chat-card-head .chat-card-link")).toContain("flex: none");
    expect(ruleBody(studioCss, ".pr-card .key-group")).toContain("margin-inline-start: auto");
  });

  it("shares one control size and spacing across the inset and full-width title rows", () => {
    expect(appCss).toContain("--title-row: 40px");
    expect(appCss).toContain("--space-12: 24px");
    expect(ruleBody(studioCss, ".studio-win[data-workspace]")).toContain(
      "--head-key-size: var(--space-12)",
    );
    expect(ruleBody(studioCss, '.studio-win[data-layout="open"] .studio-main')).toContain(
      "--panel-head-height: calc(var(--title-row) - 2 * var(--title-inset))",
    );
    expect(ruleBody(sidePanelCss, ".open-track")).toContain("height: 30px");
    expect(ruleBody(sidePanelCss, ".open-track .sp-tablist")).toContain("height: 100%");
    expect(studioCss.match(/--head-key-size:/g)).toHaveLength(1);
    expect(
      ruleBody(studioCss, ".studio-win[data-workspace] :is(.lstrip, .wtop, .studio-head)"),
    ).toContain("gap: var(--space-4)");
    expect(
      ruleBody(studioCss, ".studio-win[data-workspace] :is(.lstrip, .wtop) > .ghost"),
    ).toContain("width: var(--head-key-size)");
  });

  it("right-aligns Search and New with the open sidebar's list controls", () => {
    expect(ruleBody(studioCss, ".lstrip > .head-keys")).toContain("margin-left: auto");
    expect(ruleBody(studioCss, ".studio-win[data-workspace] .lstrip")).toContain(
      "padding-right: var(--space-6)",
    );
  });

  it("keeps a closed panel invisible when a sidebar toggle changes it to an overlay", () => {
    const closed = ruleBody(studioCss, ".studio-aside:not([data-open])");
    expect(closed).toContain("opacity: 0;");
    expect(closed).toContain("visibility: hidden;");
    expect(closed).toContain("visibility 0s linear var(--dur-slide-out)");
    expect(closed).toContain("opacity 0s linear var(--dur-slide-out)");
    expect(closed).toContain("width var(--dur-slide-out) var(--ease-slide)");
    const slot = ruleBody(studioCss, ".studio-aside");
    expect(slot).toContain("width var(--dur-slide) var(--ease-slide)");
    expect(slot).toContain("overflow: clip");
    expect(slot).not.toContain("justify-content: flex-end");
    expect(ruleBody(studioCss, ".studio-aside[data-overlay]")).toContain("inset: 0 0 0 auto");
    expect(ruleBody(studioCss, ".studio-aside-panel")).toContain("width: var(--aside-w, 560px)");
    expect(ruleBody(studioCss, ".studio-aside[data-overlay]")).not.toMatch(
      /transform|opacity|visibility/,
    );
    expect(ruleBody(studioCss, ".studio-aside-panel")).not.toContain("transform");
  });

  it("shares tab space independently of selection and incoming counts", () => {
    expect(ruleBody(sidePanelCss, ".sp-tabs .key.sp-tab")).toContain("flex: 1 1 0;");
    expect(sidePanelCss).not.toMatch(/\.sp-tab\s*\{[^}]*flex-basis:\s*auto/);
    expect(
      ruleBody(sidePanelCss, '.open-track .sp-tabs .key.sp-tab[aria-selected="true"]'),
    ).not.toContain("font-weight");
  });

  it("paints one panel tint over the app's glass throughout a sidebar toggle", () => {
    const folded = '.studio-win:is([data-layout="rail"], [data-layout="solo"])';
    const moving = ".studio-win[data-shell-dock]";
    expect(ruleBody(studioCss, folded)).toContain("background: var(--panel);");
    expect(ruleBody(studioCss, moving)).toContain("background: transparent;");
    expect(ruleBody(studioCss, `${moving} .studio-main`)).toContain("background: var(--panel);");
    expect(ruleBody(studioCss, ".studio-aside[data-overlay]")).toContain(
      "background: var(--panel-solid);",
    );
  });

  it("keeps the frosted title row out of the mount dissolve when the sidebar toggles", () => {
    const heads = ruleBody(
      studioCss,
      ".studio-win[data-overlay-head] .studio-head,\n.studio-win[data-overlay-head] > .wtop",
    );
    expect(heads).toMatch(/animation:\s*none;/);
  });

  // Regression: a narrow window's sidebar sat on the see-through glass, so the
  // chat behind it showed through.
  it("opens a narrow window's sidebar on a solid surface", () => {
    const inset = ruleBody(studioCss, ".studio-win:not([data-shell-dock]) .peek");
    expect(inset).toContain("inset: var(--title-row) auto var(--space-4) var(--space-4)");
    expect(inset).toContain("max-width: calc(100% - 2 * var(--space-4))");
    expect(inset).toContain("border-radius: var(--radius-card)");
    // Solid, so the chat can't show through on macOS; the window's own grey, so it reads as part of it.
    expect(ruleBody(studioCss, ".peek")).toMatch(/background:\s*var\(--panel-solid\)/);
    expect(ruleBody(studioCss, ".peek")).toContain(
      "opacity var(--dur-slide-out) var(--ease-in-out)",
    );
    expect(ruleBody(studioCss, ".peek[data-open]")).toContain(
      "transform var(--dur-slide) var(--ease-expo)",
    );
  });

  // Regression: "You have a new question" sat on the Studio key, a see-through
  // wash, and was hard to read over the conversation.
  it("floats the transcript's jump controls on a solid surface", () => {
    const body = ruleBody(studioCss, ".transcript-new-pill,\n.transcript-to-bottom");
    expect(body).toMatch(/--float-fill:\s*var\(--panel-solid\)/);
    expect(body).toMatch(/background:\s*var\(--float-fill\)/);
  });

  it("lines up the bottom arrow with the prompt picker, without a floating shadow", () => {
    const rail = ruleBody(outlineCss, ".prompt-outline");
    expect(rail).toContain("right: var(--jump-right)");
    expect(rail).toContain("width: var(--jump-size)");
    const arrow = ruleBody(appCss, ".transcript-to-bottom");
    expect(arrow).toContain("right: var(--jump-right)");
    expect(arrow).toContain("width: var(--jump-size)");
    expect(arrow).toContain("height: var(--jump-size)");
    expect(ruleBody(studioCss, ".dropdown-trigger,\n.transcript-to-bottom")).toContain(
      "box-shadow: inset 0 0 0 1px var(--border-strong);",
    );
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
