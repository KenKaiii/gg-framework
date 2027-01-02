import { describe, expect, it } from "vitest";
import studioCss from "./Studio.css?raw";
import deckCss from "./Deck.css?raw";
import appearanceCss from "./AppearancePicker.css?raw";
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

  it("keeps sidebar alerts distinct from project tints and neutral activity", () => {
    const attention = '.srow-mark:is([data-status="ask"], [data-status="plan"])';
    expect(ruleBody(studioCss, attention)).toContain("var(--status-attention)");
    expect(ruleBody(studioCss, '.srow-mark[data-status="bad"]')).toContain("var(--status-failed)");
    expect(ruleBody(studioCss, '.srow-mark[data-status="limited"]')).toContain("var(--warning)");
    expect(ruleBody(studioCss, ".srow-mark")).toContain("color: var(--status-ink, inherit)");
  });

  it("aligns MCP errors with the server name and wraps long diagnostics", () => {
    const notes = ruleBody(studioCss, ".mcp-notes");
    expect(notes).toContain("flex-direction: column");
    expect(notes).not.toMatch(/padding|margin/);
    expect(ruleBody(appCss, ".mcp-notes")).toBeUndefined();
    expect(ruleBody(studioCss, ".cs-txt:has(.mcp-notes)")).toContain("overflow-wrap: anywhere");
  });

  it("falls back to the native panel grey when floating glass is unavailable", () => {
    expect(appCss).toMatch(/--panel-solid:\s*#27282b/);
    expect(ruleBody(studioCss, ':root.platform-macos:not([data-theme="light"])')).toMatch(
      /--panel-solid:\s*#2d2d2f/,
    );
    expect(ruleBody(appCss, ":root")).toContain("--float-material: var(--panel-solid)");
    expect(ruleBody(appCss, ":root")).toContain("--float-blur: none");
    expect(appCss).toMatch(
      /@supports \(backdrop-filter:[^{]+\{\s*:root\s*\{[^}]*--float-material: var\(--float-tint\);[^}]*--float-blur: blur\(18px\)/,
    );
    expect(appCss).toMatch(
      /@media \(prefers-reduced-transparency: reduce\)\s*\{\s*:root\s*\{[^}]*--float-material: var\(--panel-solid\);[^}]*--float-blur: none/,
    );
  });

  it("shares one glass surface across dialogs, pickers and menus", () => {
    const surface = studioCss.match(/\.modal,\n\.pop-panel,[^{]+\{[^}]+\}/)?.[0];
    for (const name of [
      "ctx-menu",
      "slash-menu",
      "dropdown-menu",
      "model-menu",
      "winlayout-menu",
      "uring-card",
      "prompt-preview",
      "selection-bar",
      "wn-lounge",
      "plan-review",
      "imgview-back",
    ]) {
      expect(surface).toContain(`.${name}`);
    }
    expect(surface).toContain("background: var(--float-material)");
    expect(surface).toContain("backdrop-filter: var(--float-blur)");
    expect(surface).toContain("box-shadow: var(--float-rim), var(--float-shadow)");
    expect(ruleBody(appearanceCss, ".modal.appearance-picker")).not.toMatch(
      /background|box-shadow/,
    );
  });

  it("lets the model download dialog fit the shared modal width on narrow windows", () => {
    expect(ruleBody(studioCss, ".modal")).toContain("width: min(460px, 90vw)");
    expect(appCss).not.toMatch(/\.hf-modal\s*\{[^}]*min-width/);
  });

  it("switches action text and background together when previewing light or dark", () => {
    expect(ruleBody(appearanceCss, ".look-actions .cs-pill")).toContain("transition: none");
  });

  it("tints reply cards over the wallpaper without adding a blur per message", () => {
    const frame = ruleBody(appCss, ".markdown .code-block,\n.markdown [data-footnote]");
    for (const card of [frame, ruleBody(appCss, ".shell-run"), ruleBody(studioCss, ".chat-card")]) {
      expect(card).toContain("background: var(--thread-card)");
      expect(card).not.toContain("backdrop-filter");
    }
    expect(ruleBody(studioCss, ":root[data-wallpaper]")).toMatch(/--thread-card:.*transparent/);
    expect(studioCss).toMatch(
      /prefers-reduced-transparency: reduce\) \{\s*:root\[data-wallpaper\] \{[^}]*--thread-card: var\(--field-solid\)/,
    );
  });

  it("shares palette ink across code, review diffs and chart series", () => {
    expect(appCss).toMatch(/--accent-ink:.*var\(--heat\)/);
    expect(ruleBody(studioCss, ":is(.markdown, .review-line)")).toMatch(
      /\.hljs-keyword[^}]*var\(--accent-ink\)/,
    );
    expect(ruleBody(appCss, ".chart")).toContain("--chart-1: var(--heat)");
    for (let i = 2; i <= 8; i++) {
      expect(appCss).toContain(`--chart-${i}: oklch(from var(--heat)`);
    }
  });

  it("reserves the same picker frame for all wallpaper collections and palettes", () => {
    expect(ruleBody(appearanceCss, ".modal.appearance-picker")).toContain(
      "height: min(403px, 100%)",
    );
    const list = ruleBody(appearanceCss, ".look-grid,\n.look-palettes");
    expect(list).toContain("flex: 1");
    expect(list).toContain("overflow-y: auto");
  });

  it("keeps each collection on the same twelve thumbnail slots as Scenes", () => {
    const grids = [...appearanceCss.matchAll(/\.look-grid \{([^}]+)\}/g)];
    expect(grids).toHaveLength(2);
    for (const [, grid] of grids) {
      const rows = grid?.match(/grid-template-rows: repeat\((\d+), minmax\(max-content, 1fr\)\)/);
      const columns = grid?.match(/grid-template-columns: repeat\((\d+),/);
      expect(Number(rows?.[1]) * Number(columns?.[1])).toBe(12);
    }
  });

  it("holds the Waves screen on the shell behind controls, separate from drift and glow", () => {
    const folds = appCss.match(/--waves:([^;]+)/)?.[1] ?? "";
    expect(folds.match(/radial-gradient/g)?.length).toBeGreaterThan(1);
    expect(folds).not.toContain("--waves-screen");
    const dots = ruleBody(studioCss, ":root[data-wallpaper] .studio-win[data-layout]::before");
    expect(dots).toContain("opacity: 0");
    expect(dots).toContain("pointer-events: none");
    expect(
      ruleBody(studioCss, ':root[data-wallpaper="waves"] .studio-win[data-layout]::before'),
    ).toContain("opacity: 1");
    expect(dots).toContain("var(--waves-screen) 0 0 / 4px 4px repeat");
    expect(dots).not.toMatch(/animation|transform|filter/);
    expect(studioCss).toContain("animation: scene-out var(--dur-xfade) var(--ease-in-out) both");
    expect(studioCss.match(/var\(--waves-screen\)/g)).toHaveLength(1);
    expect(ruleBody(studioCss, ".app::before")).toContain("display: none");
    expect(ruleBody(studioCss, ":root[data-wallpaper] .app::after")).toContain("var(--wallpaper)");
    expect(ruleBody(studioCss, ":root[data-drift] .app::after")).toContain(
      "animation: scene-drift",
    );
    const preview = ruleBody(appearanceCss, '.appearance-picker [data-preview="waves"]::before');
    expect(preview).toContain("var(--waves-screen) 0 0 / 3px 3px repeat");
    expect(preview).toContain("pointer-events: none");
  });

  it("applies custom palette surfaces after the macOS glass defaults", () => {
    const palette = ":root[data-theme][data-palette]";
    expect(studioCss.indexOf(palette)).toBeGreaterThan(
      studioCss.indexOf(':root.platform-macos:not([data-theme="light"])'),
    );
    expect(ruleBody(studioCss, palette)).toContain("--panel-solid: var(--look-panel)");
    expect(ruleBody(studioCss, palette)).toContain("--glass: var(--look-base)");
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

  it("places project templates below the centered button, not in the empty first row", () => {
    expect(ruleBody(studioCss, ".mode-start-actions .start-deck")).toContain("grid-row: 2");
    expect(ruleBody(studioCss, ".mode-start-actions .start-deck + .bottom")).toContain(
      "grid-row: 3",
    );
  });

  it("starts the composer and project action before revealing prompt templates", () => {
    const controls =
      ".studio-main > .dock > .deck[data-start-entrance],\n.mode-start-actions > .start-greeting ~ :not(.bottom)";
    const templates = ":is(.dock[data-session-start], .mode-start-actions) > .bottom";
    expect(ruleBody(appCss, controls)).toContain(
      "animation: dissolve-in var(--dur-enter) var(--ease-out) backwards;",
    );
    expect(ruleBody(appCss, templates)).toContain(
      "animation: fade-in var(--dur-enter) var(--ease-out) 80ms backwards;",
    );
  });

  it("spaces wrapped prompt templates equally across and down", () => {
    expect(ruleBody(studioCss, ".sugg")).toMatch(/gap:\s*var\(--space-5\);/);
  });

  it("bounds the new session to the viewport even when its dock grows", () => {
    const start = ruleBody(studioCss, ".studio-main > .dock[data-session-start]");
    expect(start).toContain("min-height: min(calc(100% - var(--title-row)), calc(50% + 78px))");
    expect(start).not.toContain("--dock-h");
    expect(ruleBody(studioCss, ".dock[data-session-start] > .bottom[inert]")).toContain(
      "display: none",
    );
    expect(studioCss).not.toContain(".transcript > .home2");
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

  it("keeps the markdown image card's outline on its picture as the chat narrows", () => {
    expect(ruleBody(studioCss, ".markdown .md-img")).toContain("max-width: min(100%, 420px)");
    expect(ruleBody(studioCss, ".markdown .md-img .img-thumb")).toContain("max-width: 100%");
  });

  it("leaves transparent corners unframed on sent and received images", () => {
    for (const selector of [".user-img", ".img-card"]) {
      expect(ruleBody(studioCss, selector)).toContain("border: 0;");
    }
    expect(studioCss).not.toMatch(/\.(?:user-img-open|img-card)::after/);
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
    expect(track).toContain("margin-top: calc(var(--title-row) + var(--space-12))");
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

  it("aligns sidebar notices with the heading or the first session row, even when wrapped", () => {
    const standalone = ruleBody(studioCss, ".side-scroll > .side-note");
    expect(standalone).toContain("margin-top: var(--space-8)");
    expect(standalone).toContain("padding-block: calc((var(--space-12) - 1lh) / 2)");
    expect(ruleBody(studioCss, ".side-block .side-note")).toContain(
      "padding-block: calc((30px - 1lh) / 2)",
    );
    expect(ruleBody(studioCss, ".side-note")).toContain("overflow-wrap: anywhere");
  });

  it("keeps sidebar rows the same width across modes without disabling scrolling", () => {
    const list = ":is(.slist, .play-side) > .side-scroll";
    expect(ruleBody(studioCss, ".side-scroll")).toMatch(/overflow-y:\s*auto/);
    expect(ruleBody(studioCss, list)).toMatch(/scrollbar-width:\s*none/);
    expect(ruleBody(studioCss, `${list}::-webkit-scrollbar`)).toMatch(/display:\s*none/);
  });

  it("reserves the exact Git row height offscreen, except on branches with detail", () => {
    const pane = ".studio-win[data-workspace] .git-pane";
    const rows = ruleBody(
      sidePanelCss,
      `${pane} .review-content > .sp-list > li,\n${pane} .branch-picker > .sp-list > li:not(:has(.sp-row-detail))`,
    );
    const height = ruleBody(sidePanelCss, `${pane} .sp-row`)?.match(/height: (\d+px);/)?.[1];
    expect(height).toBeDefined();
    expect(rows).toContain("content-visibility: auto;");
    expect(rows).toContain(`contain-intrinsic-block-size: ${height};`);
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

  it("keeps Settings on the workspace wallpaper, sidebar tint and title row", () => {
    expect(ruleBody(studioCss, ".settings-screen")).not.toContain("background:");
    expect(ruleBody(studioCss, ".settings-side")).not.toContain("background:");
    expect(studioCss).not.toMatch(/\.lbody \.settings-side\s*\{[^}]*background:/);
    expect(ruleBody(studioCss, ".cs-col .cs-rows")).toContain("background: var(--thread-card)");
    expect(appSource).not.toMatch(/mainLabel: "Settings"[^}]*bareHead/);
    const scroll = ruleBody(studioCss, ".studio-win[data-overlay-head] .cs-scroll");
    expect(scroll).toContain("padding-top: var(--settings-top)");
    expect(scroll).toContain("scroll-padding-top: calc(var(--settings-top) + var(--space-4))");
  });

  it("shares the AI Providers switch across Settings without page-specific overrides", () => {
    const toggle = ".settings-screen .cs-col .toggle";
    const on = `${toggle}[aria-checked="true"]`;
    expect(ruleBody(studioCss, toggle)).toContain("width: 42px");
    expect(ruleBody(studioCss, `${toggle}::before`)).toContain("border: 1px solid currentColor");
    expect(ruleBody(studioCss, on)).toContain("background: var(--provider-accent)");
    expect(ruleBody(studioCss, `${on}::after`)).toContain("transform: translateX(16px)");
    expect(studioCss).not.toMatch(/\.providers-list[^{]*\.toggle/);
  });

  it("anchors Settings text, scroll gutters and header while each page loads", () => {
    expect(ruleBody(studioCss, ".cs-scroll")).toContain("scrollbar-gutter: stable both-edges");
    expect(ruleBody(studioCss, ".cs-scroll")).toContain("overflow-y: scroll");
    expect(ruleBody(studioCss, ".cs-inline-nav .side-scroll")).toContain("scrollbar-width: none");
    expect(ruleBody(studioCss, '.cs-side .side-row[aria-selected="true"]')).not.toContain(
      "font-weight",
    );
    expect(ruleBody(studioCss, ".cs-head")).toContain("min-height: 28px");
    expect(ruleBody(studioCss, ".cs-quote::before")).toContain("content: attr(data-line)");
    expect(ruleBody(appCss, ".settings-screen .settings-page")).toContain("animation: fade-in");
    expect(
      ruleBody(
        appCss,
        ".settings-screen.is-waiting .settings-page,\n.settings-screen.is-waiting .provider-heading",
      ),
    ).toContain("visibility: hidden");
  });

  it("keeps the Settings gaps and insets owned by the column, not the floating tab layout", () => {
    const page = ruleBody(studioCss, ".cs-col .settings-page");
    expect(page).toContain("gap: 0");
    expect(page).toContain("padding: 0");
    expect(ruleBody(studioCss, ".cs-row:has([data-appearance-trigger])")).toContain(
      "flex-wrap: wrap",
    );
    expect(ruleBody(studioCss, ".cs-row:has([data-appearance-trigger]) .cs-txt")).toContain(
      "flex-basis: 18em",
    );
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

  it("keeps the main panel flush with the window when the sidebar opens", () => {
    expect(ruleBody(studioCss, ".studio-win")).not.toMatch(/padding|gap/);
    expect(ruleBody(studioCss, ".lcol")).not.toContain("margin");
    expect(ruleBody(studioCss, ".studio-main")).not.toContain("border-radius");
    const overlay = ".studio-win[data-overlay-head] .studio-main";
    expect(ruleBody(studioCss, `${overlay} .transcript`)).toContain(
      "padding-top: calc(var(--title-row) + var(--space-4))",
    );
    expect(ruleBody(studioCss, `${overlay} .picker-list`)).toContain(
      "padding-top: calc(var(--title-row) + var(--space-2))",
    );
    expect(studioCss).not.toMatch(/\[data-layout="open"\][^{]*\.studio-main\b/);
  });

  it("shares one control size and spacing across both title rows", () => {
    expect(appCss).toContain("--title-row: 40px");
    expect(appCss).toContain("--space-12: 24px");
    expect(ruleBody(studioCss, ".studio-win[data-workspace]")).toContain(
      "--head-key-size: var(--space-12)",
    );
    expect(ruleBody(studioCss, ".studio-head")).toContain("height: var(--title-row)");
    expect(ruleBody(studioCss, ".lstrip,\n.wtop")).toContain("height: var(--title-row)");
    expect(ruleBody(sidePanelCss, ".open-track")).toContain("height: var(--head-key-size)");
    const tablist = ruleBody(sidePanelCss, ".open-track .sp-tablist");
    expect(tablist).toContain("height: 100%");
    expect(tablist).toContain("padding: 0;");
    expect(studioCss.match(/--head-key-size:/g)).toHaveLength(1);
    expect(
      ruleBody(studioCss, ".studio-win[data-workspace] :is(.lstrip, .wtop, .studio-head)"),
    ).toContain("gap: var(--space-4)");
    expect(
      ruleBody(studioCss, ".studio-win[data-workspace] :is(.lstrip, .wtop) > .ghost"),
    ).toContain("width: var(--head-key-size)");
  });

  it("gives the rail island the same gap on both sides", () => {
    expect(ruleBody(studioCss, ".rail")).toContain("width: var(--icon-rail)");
    expect(ruleBody(studioCss, ".rail")).toContain("padding-inline: var(--shell-inset);");
    expect(ruleBody(studioCss, ".rail-island")).toContain("width: 100%");
    expect(ruleBody(studioCss, ".rail-island")).toContain("align-items: center");
    expect(ruleBody(studioCss, ".studio-win[data-workspace] .lstrip")).toContain(
      "padding-right: var(--space-6)",
    );
  });

  it("keeps a closed panel invisible when a sidebar toggle changes it to an overlay", () => {
    const closed = ruleBody(studioCss, ".studio-aside:not([data-open])");
    expect(closed).toContain("opacity: 0;");
    expect(closed).toContain("visibility: hidden;");
    expect(closed).toContain("visibility 0s linear var(--dur-sidebar)");
    expect(closed).toContain("opacity var(--dur-sidebar) var(--ease-slide)");
    expect(closed).toContain("width var(--dur-sidebar) var(--ease-slide)");
    const slot = ruleBody(studioCss, ".studio-aside");
    expect(slot).toContain("width var(--dur-sidebar) var(--ease-slide)");
    expect(slot).toContain("overflow: clip");
    expect(slot).toContain("justify-content: flex-end");
    expect(ruleBody(studioCss, ".studio-aside[data-overlay]")).toContain(
      "width: var(--aside-w, 560px)",
    );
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

  it("compacts the tools, not their icons, within the space left by the panel controls", () => {
    expect(ruleBody(sidePanelCss, ".open-track")).toContain("container: open-track / inline-size");
    expect(sidePanelCss).toMatch(
      /@container open-track [^{]+\{\s*\.sp-tablist:has\(> :nth-child\(7\)\)\s*\{[^}]*--tool-label: none/,
    );
    expect(ruleBody(sidePanelCss, ".open-track .sp-tab-label")).toContain("var(--tool-label");
    expect(sidePanelCss).not.toMatch(/\.sp-tab \.ui-icon\s*\{[^}]*display: none/);
    expect(ruleBody(sidePanelCss, ".sp-tool-icon .lk-dot")).toContain("position: absolute");
  });

  it("keeps wallpaper out of the rail and panels in both themes and custom palettes", () => {
    for (const token of ["--scene-rail", "--scene-foot", "--scene-rim"]) {
      expect(appCss.match(new RegExp(`${token}: #[a-f0-9]{6};`, "g"))).toHaveLength(2);
    }
    const palette = ruleBody(studioCss, ":root[data-theme][data-palette]");
    expect(palette).toContain("--scene-rail: var(--look-panel)");
    expect(palette).toContain("--scene-foot: var(--look-base)");
    const fill = ruleBody(studioCss, ":root[data-wallpaper]")?.match(
      /--scene-panel: ([^;]+);/,
    )?.[1];
    expect(fill).toContain("ellipse var(--scene-radius, 125%)");
    expect(fill).toContain("var(--scene-rail)");
    expect(fill).toContain("var(--scene-foot)");
    expect(fill).not.toMatch(/wallpaper|transparent/);
    expect(ruleBody(studioCss, ":root[data-wallpaper] .rail-island")).toContain(
      "background: var(--scene-panel)",
    );
  });

  it("shares the sidebar finish in both split and overlay layouts, keeping the tool rail clear", () => {
    const outgoing =
      ':root[data-wallpaper] .studio-win[data-shell-dock="hide"] .peek :is(.slist, .play-side)';
    const list = ":root[data-wallpaper] .lbody :is(.slist, .play-side, .settings-side)";
    const pane = ":root[data-wallpaper] .studio-aside .studio-aside-panel > .pv";
    const overlay = ":root[data-wallpaper] .studio-aside[data-overlay]";
    expect(ruleBody(studioCss, `${outgoing},\n${list},\n${pane}`)).toContain(
      "background: var(--scene-panel)",
    );
    expect(
      ruleBody(studioCss, `${overlay},\n:root[data-wallpaper] .studio-win > .shell-shade`),
    ).toContain("background: transparent");
    const reduced = `@media (prefers-reduced-transparency: reduce) {\n  ${overlay}`;
    expect(ruleBody(studioCss, reduced)).toContain("background: var(--glass-solid)");
    expect(ruleBody(studioCss, ":root[data-wallpaper] .studio-aside-panel")).toBeUndefined();
    expect(ruleBody(studioCss, ".studio-win .studio-aside-panel > .open-tabs")).not.toContain(
      "background:",
    );
    expect(ruleBody(studioCss, ".studio-win .studio-aside-panel > .pv")).toContain(
      "border-radius: var(--pane-radius)",
    );
    const panes = ruleBody(studioCss, `${outgoing},\n${list}`);
    expect(panes).toContain("margin-bottom: var(--shell-inset)");
    expect(panes).not.toMatch(/margin(-top|-block)?:/);
  });

  it("keeps the rail level with the list when the title floats over the window", () => {
    expect(ruleBody(studioCss, ".rail")).not.toMatch(/padding(-top|-block)?:/);
    const floating = '.studio-win[data-overlay-head][data-layout="rail"] .rail';
    expect(ruleBody(studioCss, floating)).toContain("padding-top: var(--title-row)");
  });

  it("aligns both sidebar edges and the Settings key with the footer", () => {
    expect(ruleBody(studioCss, ".studio-win")).toContain("--window-inset: var(--shell-inset)");
    expect(ruleBody(studioCss, ".studio-main > .dock > .deck")).toContain(
      "margin-bottom: var(--window-inset)",
    );
    expect(ruleBody(studioCss, ".rail")).toContain(
      "padding-bottom: calc(var(--window-inset) + (var(--key-height) - var(--icon-rail-btn)) / 2)",
    );
    expect(
      ruleBody(studioCss, ":root[data-wallpaper] .peek .rail-host > .rbtn:last-child"),
    ).toContain("height: var(--key-height)");
  });

  it("lines up panel controls and content with the same right and bottom window edge", () => {
    expect(ruleBody(studioCss, ".studio-aside-panel")).toContain(
      "padding: 0 var(--shell-inset) var(--shell-inset);",
    );
    expect(ruleBody(studioCss, ".studio-win .studio-aside-panel > .open-tabs")).not.toMatch(
      /margin(-bottom|-block)?:/,
    );
    const headers =
      ".studio-win[data-workspace] > .wtop,\n.studio-win[data-workspace] .studio-head";
    expect(ruleBody(studioCss, headers)).toContain("padding-right: var(--window-inset)");
    expect(
      ruleBody(studioCss, '.studio-win[data-layout="solo"] .studio-aside-panel'),
    ).toBeUndefined();
  });

  it("counts the inner panel gap only once beside a bare rail", () => {
    expect(appCss).toContain("--shell-inset: var(--space-4)");
    expect(appCss).toContain("--space-4: 8px");
    expect(appCss).toContain("--rail-island-width: 44px");
    expect(appCss).toContain("--side-w: 264px");
    expect(appCss).toContain(
      "--icon-rail: calc(var(--rail-island-width) + 2 * var(--shell-inset))",
    );
    const overlay =
      '.studio-win[data-layout="rail"] .studio-aside[data-overlay] > .studio-aside-panel';
    const expanded = '.studio-win[data-layout="rail"][data-expanded] .studio-aside-panel';
    expect(ruleBody(studioCss, `${overlay},\n${expanded}`)).toContain("padding-left: 0");
    expect(studioCss.match(/\.studio-aside-panel\s*\{[^}]*padding-left:/g)).toHaveLength(1);
  });

  it("lines up the private note and chat fields even when the note footer has no actions", () => {
    expect(ruleBody(deckCss, ".deck-rail")).toContain(
      "min-height: calc(var(--key-height) + var(--space-2))",
    );
    expect(
      ruleBody(studioCss, ".studio-win .studio-aside-panel > .pv:has(.review-editor)"),
    ).toContain("padding-bottom: 0");
    expect(ruleBody(sidePanelCss, ".deck.review-editor")).toContain(
      "margin: var(--space-4) var(--space-6) 0",
    );
  });

  it("keeps a fixed bottom inset outside both scrollers and the full resize target inside", () => {
    const cards = ruleBody(
      studioCss,
      ".studio-win .studio-aside-panel > .pv,\n.studio-win .side-host > :is(.slist, .play-side, .settings-side)",
    );
    expect(cards).toContain("overflow: clip");
    expect(cards).toContain("padding-bottom: var(--window-inset)");
    expect(ruleBody(studioCss, ".studio-win .pv-split")).toContain("left: 0");
    const files = ruleBody(
      sidePanelCss,
      ".git-pane :is(.review-content, .sp-body):has(> .sp-list)",
    );
    expect(files).toContain("padding-bottom: var(--space-6)");
    expect(files).toContain("scroll-padding-bottom: var(--space-6)");
    expect(files).toContain("calc(100% - var(--space-6))");
  });

  it("tints toolbar groups like the sidebar without doubling the tint on each tab", () => {
    expect(ruleBody(studioCss, ":root[data-wallpaper] .studio-win")).toContain(
      "--head-key: var(--scene-rail)",
    );
    expect(ruleBody(sidePanelCss, ".open-track .sp-tablist")).toContain(
      "background: var(--head-key)",
    );
    expect(
      ruleBody(sidePanelCss, ".open-track .sp-tabs .key.sp-tab,\n.studio .open-track > .ghost"),
    ).toContain("background: transparent");
    expect(
      ruleBody(sidePanelCss, '.open-track .sp-tabs .key.sp-tab[aria-selected="true"]'),
    ).toContain("background: var(--head-selected)");
  });

  it("keeps the same thread blur on live scenes unless transparency is reduced", () => {
    expect(ruleBody(studioCss, ":root[data-wallpaper]")).toContain("--thread-blur: blur(");
    expect(studioCss.match(/--thread-blur:/g)).toHaveLength(2);
    expect(studioCss).toMatch(
      /prefers-reduced-transparency: reduce\) \{\s*:root\[data-wallpaper\] \{[^}]*--thread-blur: none/,
    );
    expect(studioCss).toMatch(
      /prefers-reduced-motion: no-preference\) \{\s*\.app > \.scene-live \{[^}]*transition: opacity var\(--dur-xfade\)/,
    );
  });

  it("keeps the wallpaper blur outside the transcript's delayed entrance and moving panel clip", () => {
    const layers = ":root[data-wallpaper] .studio-main:has(+ .studio-aside)";
    const clip = ruleBody(studioCss, `${layers}::before,\n${layers} > :not(.studio-head)`);
    expect(clip).toContain("clip-path: var(--motion-clip, none)");
    expect(clip).not.toContain("transition: clip-path");
    expect(studioCss).not.toMatch(
      /:root\[data-wallpaper\] \.studio-main:has\(\+ [^){]+\)\s*\{[^}]*clip-path:/,
    );
    const thread = ruleBody(
      studioCss,
      `:root[data-wallpaper]
  .studio-main:has(
    > .transcript-frame > .transcript > :is([data-row-id], .play-msg, .play-own)
  ):not(:has(> .play-page))::before`,
    );
    expect(thread).toContain("backdrop-filter: var(--thread-blur)");
    expect(thread).toContain("display: block");
    expect(thread).toMatch(/mask-image:\s*radial-gradient\(\s*ellipse 50% 115%/);
    expect(thread).toMatch(/mask-size: [^;]*var\(--gutter-chat\)[^;]*var\(--feather\)/);
    expect(thread).toContain("mask-repeat: no-repeat");
    expect(thread).toContain("mask-composite: intersect");
    expect(thread).not.toMatch(/animation|transition/);
  });

  it("scrolls projects within the rail instead of scrolling the bottom controls away", () => {
    const strip = ruleBody(studioCss, ".proj-strip");
    expect(strip).toContain("flex: 0 1 auto");
    expect(strip).toContain("overflow-y: auto");
    expect(strip).toContain("min-height: var(--icon-rail-btn)");
    expect(ruleBody(studioCss, ".rail")).toContain("overflow: clip");
    expect(ruleBody(studioCss, ".rail-island")).toContain("flex: none");
    expect(studioCss).not.toMatch(/\.rail-island\s*\{[^}]*flex-shrink:\s*1/);
    expect(ruleBody(studioCss, ".rbtn")).toContain("flex: none");
  });

  it("preserves the divider space without a one-sided border under the moving rounded clip", () => {
    const hide = ruleBody(
      studioCss,
      ':root[data-wallpaper] .studio-win[data-shell-dock="hide"] .rail + .studio-main',
    );
    expect(hide).toContain("border-left: 0");
    expect(hide).toContain("padding-left: 1px");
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

  it("keeps the split chat laid out but invisible behind an expanded panel", () => {
    const hidden = ruleBody(studioCss, ".studio-main[hidden]");
    expect(hidden).toContain("visibility: hidden");
    expect(hidden).toContain("inset: 0 var(--aside-w, 560px) 0 0");
    expect(hidden).not.toContain("display: none");
    expect(
      ruleBody(studioCss, '.studio-win[data-shell-panel="expand"] .studio-main[hidden]'),
    ).toContain("visibility: visible");
    expect(ruleBody(studioCss, ".studio-main > * > *")).toContain("--shell-cut: 0px");
  });

  it("sizes the frosted title to the panel edge without clipping or turning off its blur", () => {
    const main = ".studio-main:has(+ .studio-aside)";
    expect(studioCss).not.toContain("--overlay-cut");
    expect(studioCss).toContain("opacity var(--handoff) var(--ease-out) var(--handoff)");
    expect(studioCss).toContain("opacity var(--handoff) var(--ease-in),");
    const head = ruleBody(studioCss, `.studio-win[data-overlay-head] ${main} > .studio-head`);
    expect(head).toContain("right: var(--shell-cut)");
    expect(head).toContain("padding-inline-end: min(var(--window-inset), var(--half-head))");
    expect(head).toContain("overflow-x: clip");
    expect(head).not.toMatch(/clip-path|transition/);
    expect(studioCss).not.toMatch(
      /\[data-(?:shell-panel|panel-title|expanded)\][^{]*(?:\.studio-head|\.wtop)[^{]*::(?:before|after)\s*\{[^}]*display: none/,
    );
  });

  it("restores the frost before revealing the title and chat under a closing overlay", () => {
    const overlay = ".studio-win:not([data-shell-dock]):has(.studio-aside[data-overlay])";
    const frosts = ["before", "after"]
      .map((layer) => `${overlay}\n    :is(.studio-main, .studio-head)::${layer}`)
      .join(",\n  ");
    expect(ruleBody(studioCss, frosts)).toContain("opacity var(--handoff) var(--ease-out);");
    const hidden = ".studio-main:has(+ .studio-aside[data-overlay][data-open]:not([data-fit]))";
    expect(ruleBody(studioCss, hidden)).toContain("visibility: hidden;");
    expect(ruleBody(studioCss, hidden)).not.toContain("opacity");
    expect(studioCss).not.toContain(":is(.studio-main, .wtitle, .wtrail)");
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
    expect(inset).toContain("--peek-start: var(--shell-inset)");
    expect(inset).toContain("inset: var(--title-row) auto var(--shell-inset) var(--peek-start)");
    expect(inset).toContain("max-width: calc(100% - var(--shell-inset) - var(--peek-start))");
    expect(inset).toContain("border-radius: var(--pane-radius)");
    // Solid, so the chat can't show through on macOS; the window's own grey, so it reads as part of it.
    expect(ruleBody(studioCss, ".peek")).toMatch(/background:\s*var\(--panel-solid\)/);
    expect(ruleBody(studioCss, ".peek")).toContain("opacity var(--dur-sidebar) var(--ease-slide)");
    expect(ruleBody(studioCss, ".peek[data-open]")).toContain(
      "transform var(--dur-sidebar) var(--ease-slide)",
    );
  });

  it("uses the docked finish instead of repainting the wallpaper in both floating layouts", () => {
    const peek = ":root[data-wallpaper] .studio-win:not([data-shell-dock]) .peek";
    expect(ruleBody(studioCss, peek)).toContain("background: transparent");
    expect(ruleBody(studioCss, peek)).toContain("gap: var(--shell-inset)");
    const panes = `${peek} > :is(.rail, .side-slot)`;
    expect(ruleBody(studioCss, panes)).toContain("background: var(--scene-panel)");
    expect(ruleBody(studioCss, panes)).toContain("overflow: hidden");
    expect(ruleBody(studioCss, `${panes}::before`)).toBeUndefined();
    expect(ruleBody(studioCss, `${peek} > .rail`)).toContain("width: var(--rail-island-width)");
    expect(ruleBody(studioCss, `${peek} > .side-slot`)).toContain("min-width: 0");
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
