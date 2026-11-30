import { describe, expect, it } from "vitest";

// Guard: every looping CSS animation must follow the window's motion level.
// A loop that ignores `--loop-play-state` keeps repainting in background
// windows (see `:root[data-motion]` in App.css): that is how the plan-mode
// shimmer, the signal arcs and the scorecard's rank shimmer were missed by
// the old hand-kept pause list.

/** Every stylesheet next to this test, as text, keyed by "./Name.css". */
const SHEETS = import.meta.glob<string>("./*.css", {
  query: "?raw",
  import: "default",
  eager: true,
});
const LOOP_STATE = "var(--loop-play-state, running)";

function lastIndex(list: readonly string[], test: (item: string) => boolean): number {
  for (let i = list.length - 1; i >= 0; i--) {
    const item = list[i];
    if (item !== undefined && test(item)) return i;
  }
  return -1;
}

/** Split a comma list at the top level (commas inside `()` don't count). */
function splitTop(value: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const ch of value) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      parts.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  parts.push(current.trim());
  return parts;
}

interface Problem {
  readonly at: string;
  readonly reason: string;
}

/** Problems in one stylesheet's looping animations. */
function loopProblems(file: string, css: string): Problem[] {
  const problems: Problem[] = [];
  for (const block of css.matchAll(/\{([^{}]*)\}/g)) {
    const body = (block[1] ?? "").replace(/\/\*[\s\S]*?\*\//g, "");
    const decls = body
      .split(";")
      .map((d) => d.trim().replace(/\s+/g, " "))
      .filter((d) => d.startsWith("animation"));
    if (!decls.some((d) => /\binfinite\b/.test(d))) continue;
    const line = css.slice(0, block.index).split("\n").length;
    const at = `${file}:${line}`;
    const stateIndex = lastIndex(decls, (d) => d.startsWith("animation-play-state:"));
    const shorthandIndex = lastIndex(decls, (d) => /^animation ?:/.test(d));
    if (stateIndex === -1) {
      problems.push({ at, reason: `loops without animation-play-state: ${LOOP_STATE}` });
      continue;
    }
    if (stateIndex < shorthandIndex) {
      problems.push({ at, reason: "animation shorthand after play-state resets it to running" });
      continue;
    }
    const states = splitTop(decls[stateIndex]?.split(":").slice(1).join(":") ?? "");
    const shorthand = decls[shorthandIndex];
    const entries = shorthand ? splitTop(shorthand.split(":").slice(1).join(":")) : [];
    if (entries.length === 0) {
      // Longhands only (iteration-count set here, name elsewhere).
      if (!states.every((s) => s === LOOP_STATE)) {
        problems.push({ at, reason: `play-state must be ${LOOP_STATE}` });
      }
      continue;
    }
    entries.forEach((entry, i) => {
      const state = states[i % states.length];
      const loops = /\binfinite\b/.test(entry);
      if (loops && state !== LOOP_STATE) {
        problems.push({ at, reason: `"${entry}" loops but its play-state is ${state}` });
      }
      if (!loops && state === LOOP_STATE) {
        problems.push({ at, reason: `one-shot "${entry}" would freeze half-played when paused` });
      }
    });
  }
  return problems;
}

describe("looping CSS animations", () => {
  const sheets = Object.keys(SHEETS).sort();

  it("finds the app stylesheets", () => {
    expect(sheets).toContain("./App.css");
  });

  it("all pause with the window's motion level", () => {
    const problems = sheets.flatMap((name) => loopProblems(name, SHEETS[name] ?? ""));
    expect(problems).toEqual([]);
  });

  it("catches a loop that ignores the motion level", () => {
    const css = ".spin {\n  animation: spin 1s linear infinite;\n}\n";
    expect(loopProblems("x.css", css)).toEqual([
      { at: "x.css:1", reason: `loops without animation-play-state: ${LOOP_STATE}` },
    ]);
  });

  it("only pauses the looping entries of a mixed list", () => {
    const good = `.a {\n  animation: pop 1s both, glow 2s infinite;\n  animation-play-state: running, ${LOOP_STATE};\n}`;
    const bad = `.a {\n  animation: pop 1s both, glow 2s infinite;\n  animation-play-state: ${LOOP_STATE};\n}`;
    expect(loopProblems("x.css", good)).toEqual([]);
    expect(loopProblems("x.css", bad).map((p) => p.reason)).toEqual([
      'one-shot "pop 1s both" would freeze half-played when paused',
    ]);
  });
});

// Guard: Home's update key is disabled while it installs, and a dimming
// :disabled rule once faded it so the progress was hard to see. No rule for
// either update key itself (as opposed to its effects) may lower its opacity.
describe("update keys", () => {
  it.each([["./UpdateBanner.css", /\.(?:update-banner|ub-row|ub-key)/]])(
    "%s never fades, including while it installs or is pressed",
    (sheet, names) => {
      const css = SHEETS[sheet] ?? "";
      const rules = (css.match(/[^{}]*\{[^}]*\}/g) ?? []).filter((rule) =>
        names.test(rule.slice(0, rule.indexOf("{"))),
      );
      expect(rules.length).toBeGreaterThan(3);
      for (const rule of rules) expect(rule).not.toMatch(/\bopacity:\s*0?\.\d/);
    },
  );
});

// Guard: the What's new window follows the Studio: the app's sans and the
// theme's tokens, so it reads right in light and dark alike.
describe("What's new window", () => {
  const css = SHEETS["./WhatsNew.css"] ?? "";
  const rule = (selector: string): string =>
    css.match(new RegExp(`(?:^|\\n)${selector.replace(/[.*]/g, "\\$&")} \\{([^}]*)\\}`))?.[1] ?? "";

  it("sets the app's sans, not a pixel face", () => {
    expect(rule(".whatsnew-window")).toContain("font-family: var(--sans)");
    expect(css).not.toMatch(/m5x7|Alagard/);
  });

  it("draws every surface and ink from theme tokens", () => {
    expect(rule(".whatsnew-window")).toContain("background: var(--panel-solid)");
    expect(rule(".wn-board")).toContain("background: var(--field-solid)");
    expect(rule(".whatsnew-highlight")).toContain("color: var(--bright)");
  });
});

// Guard: the production bundle loads AboutPage.css before App.css, so an
// About rule on a shared class lost to that class (the maker card stacked into
// one column in a release, though dev looked right). About styles only its own
// classes; the page's rows come from Studio.css.
describe("About page layout", () => {
  const css = SHEETS["./AboutPage.css"] ?? "";

  it("styles only About's own classes", () => {
    const selectors = css.replace(/\/\*[\s\S]*?\*\//g, "").match(/[^{}]+(?=\{)/g) ?? [];
    for (const sel of selectors) {
      for (const cls of sel.match(/\.[a-z][\w-]*/g) ?? []) expect(cls).toMatch(/^\.about-/);
    }
  });
});

// Guard: the CI indicator inherits its font (it was drawn for the title bar),
// so in the Git panel's tab row it rendered at the page's 16px beside 11.5px
// keys. The row gives it the keys' type.
describe("Git panel CI indicator", () => {
  it("takes the row's key type instead of inheriting the page's", () => {
    const css = SHEETS["./Deck.css"] ?? "";
    const rule = css.match(/\n\.git-tabs \.chat-head-ci \{([^}]*)\}/)?.[1] ?? "";
    const keySm = css.match(/\n\.key-sm \{([^}]*)\}/)?.[1] ?? "";
    const size = (body: string): string | undefined => body.match(/font-size:\s*([^;]+);/)?.[1];
    expect(size(rule)).toBeDefined();
    expect(size(rule)).toBe(size(keySm));
  });
});

describe("streamed word wipe", () => {
  // A landed word must paint like plain text: when the reply ends its word
  // spans are dropped, and a lasting glyph clip made the whole reply visibly
  // redraw at that moment (WebKit rasterizes clipped text differently).
  it("clips words to their glyphs only inside the wipe keyframes", () => {
    const css = SHEETS["./Studio.css"] ?? "";
    const rule = /\.markdown \.md-word \{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(rule).toContain("ink-wipe");
    expect(rule).not.toMatch(/background-clip|text-fill-color/);
  });
});

describe("class names shared by unrelated controls", () => {
  // Regression: the right-click menu's bare `.ctx-key` (shortcut label, no
  // padding) also matched the deck's context key and stripped its padding.
  it("keeps the menu's shortcut style scoped to the menu", () => {
    for (const [name, css] of Object.entries(SHEETS)) {
      expect(css, name).not.toMatch(/(^|[,}])\s*\.ctx-key\s*\{/m);
    }
  });
});
