import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Read straight from disk: inside Vitest, Vite stubs stylesheets out, so the
// app's own tests can't see a CSS rule.
const css = readFileSync(new URL("../src/Studio.css", import.meta.url), "utf8");

describe("streaming word spans", () => {
  it("are plain inline text, so lines break the same with or without them", () => {
    // Each streamed word resolves through a `.md-word` span, and the spans
    // come off when a block finishes. As inline-blocks they moved line breaks
    // (none inside "newest-first", one allowed before ";"), so every paragraph
    // re-wrapped the instant it finished: the flicker at the end of each one.
    const rule = css.match(/\.markdown \.md-word \{([^}]*)\}/)?.[1];
    expect(rule).toBeDefined();
    expect(rule).toMatch(/animation:\s*ink-wipe var\(--dur-ink\)/);
    expect(rule).not.toMatch(/display\s*:/);
    expect(rule).not.toMatch(/white-space\s*:/);
    // The letter-by-letter wipe only paints: nothing in it can move a glyph.
    const frames = css.match(/@keyframes ink-wipe \{([\s\S]*?)\n\}/)?.[1];
    expect(frames).toContain("background-position");
    expect(frames).not.toMatch(/filter|transform|translate|spacing|font|padding|margin/);
  });
});

describe("heat", () => {
  it("lands each streamed word coral and cools it by painting colour only", () => {
    const rule = css.match(/\.markdown \.md-word \{([^}]*)\}/)?.[1];
    expect(rule).toContain("ink-cool var(--dur-heat)");
    const frames = css.match(/@keyframes ink-cool \{([\s\S]*?)\n\}/)?.[1];
    expect(frames).toContain("color: var(--heat)");
    expect(frames).not.toMatch(/filter|transform|translate|spacing|font|padding|margin/);
  });

  it("keeps the heat on the needs-you marks: a question and a plan to review", () => {
    expect(css).toMatch(
      /\.g:is\(\[data-status="ask"\], \[data-status="plan"\]\) > \.g-mark \{[^}]*color: var\(--heat\)/,
    );
  });

  it("turns send coral only when there's something to send", () => {
    expect(css).toMatch(
      /\.deck \.icon-circle-primary:not\(:disabled\):not\(\.icon-circle-stop\),[^{]*\{[^}]*background: var\(--heat\);[^}]*color: var\(--on-heat\)/,
    );
  });
});
