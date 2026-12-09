#!/usr/bin/env node
// WCAG 2.2 contrast. No dependencies.
//   node contrast.mjs <fg> <bg> [<fg> <bg> …] [--label "body on card"]
//   node contrast.mjs --scan <files…>
// --scan reads CSS (and <style> blocks and Tailwind class strings in markup), resolves var()
// per theme (:root, dark and light blocks), and checks every rule that paints text on a fill:
// rules setting both, and rules setting one while the other is inherited. Pairs it cannot
// resolve are listed, never skipped silently. Exit 1 when any pair is below 4.5:1.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parseColor, contrastRatio, formatRatio, over, toHex } from "./color.mjs";
import {
  cssOf,
  parseRules,
  collectVars,
  resolveVars,
  firstColor,
  themeOf,
  bareSelector,
  decl,
  isMarkup,
  classStrings,
  twColor,
} from "./css.mjs";

const NORMAL = 4.5;
const LARGE = 3;

const verdicts = (r) =>
  `normal ${r >= NORMAL ? "PASS" : "FAIL"} · large ${r >= LARGE ? "PASS" : "FAIL"} · non-text ${
    r >= LARGE ? "PASS" : "FAIL"
  }`;

export function pairMode(args) {
  let label = "";
  const rest = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--label") label = args[++i] ?? "";
    else rest.push(args[i]);
  }
  if (rest.length < 2 || rest.length % 2) {
    return {
      code: 2,
      lines: ["usage: node contrast.mjs <fg> <bg> [<fg> <bg> …] | --scan <files…>"],
    };
  }
  const lines = [];
  let fail = false;
  for (let i = 0; i < rest.length; i += 2) {
    const [fg, bg] = [rest[i], rest[i + 1]];
    const f = parseColor(fg);
    const b = parseColor(bg);
    if (!f || !b)
      return { code: 2, lines: [`error: cannot parse ${!f ? fg : bg} (resolve var() first)`] };
    const r = contrastRatio(f, b);
    for (const [text, c] of [
      [fg, f],
      [bg, b],
    ])
      if (!c.inGamut)
        lines.push(`  note: ${text} is outside sRGB; browsers clamp it to ${toHex(c)}`);
    lines.push(`${label ? `${label}: ` : ""}${fg} on ${bg} = ${formatRatio(r)}  ${verdicts(r)}`);
    if (r < NORMAL) fail = true;
  }
  return { code: fail ? 1 : 0, lines };
}

// Text properties: a rule with none of these paints a shape, not a label.
const TEXTISH = [
  "font-size",
  "font-weight",
  "font-family",
  "font",
  "line-height",
  "letter-spacing",
  "text-align",
  "text-transform",
  "white-space",
];
const ROOTS = [":root", "html", "body", "*", ".app", "#root", "#app", "main"];
const CANVAS_VAR =
  /^--(?:color-)?(?:bg|background|canvas|paper|page|surface|base)(?:-(?:0|1|base|default|page|primary))?$/;

export function scan(files, read = (f) => readFileSync(f, "utf8")) {
  const rules = [];
  const tw = [];
  for (const file of files) {
    const text = read(file);
    rules.push(...parseRules(cssOf(file, text), file));
    if (isMarkup(file)) for (const s of classStrings(text)) tw.push({ ...s, file });
  }
  const vars = collectVars(rules);
  const themes = ["base", ...["dark", "light"].filter((t) => rules.some((r) => themeOf(r) === t))];
  const themesFor = (rule) => (themeOf(rule) === "base" ? themes : [themeOf(rule)]);
  const colorIn = (value, theme) => (value ? firstColor(resolveVars(value, vars, theme)) : null);

  const surfaces = Object.fromEntries(themes.map((t) => [t, new Map()]));
  for (const pass of ["base", "themed"])
    for (const rule of rules) {
      if ((themeOf(rule) === "base") !== (pass === "base")) continue;
      const bg = decl(rule, "background-color", "background");
      if (!bg) continue;
      for (const theme of themesFor(rule)) {
        const c = colorIn(bg.value, theme);
        if (!c) continue;
        for (const part of bareSelector(rule.selector).split(","))
          surfaces[theme].set(part.trim().split(":")[0] || ":root", c);
      }
    }

  const pageBg = (theme) => {
    for (const root of ROOTS) if (surfaces[theme].has(root)) return surfaces[theme].get(root);
    for (const t of [theme, "base"])
      for (const [name, value] of Object.entries(vars[t] ?? {}))
        if (CANVAS_VAR.test(name)) {
          const c = firstColor(resolveVars(value, vars, theme));
          if (c) return c;
        }
    return null;
  };
  const nearest = (selector, theme) => {
    const parts = bareSelector(selector)
      .split(",")[0]
      .replace(/[>+~]/g, " ")
      .split(/\s+/)
      .filter(Boolean);
    for (let i = parts.length - 1; i >= 1; i--)
      for (const key of [parts.slice(0, i).join(" "), parts[i - 1]]) {
        const hit = surfaces[theme].get(key.split(":")[0]);
        if (hit) return hit;
      }
    return surfaces[theme].get((parts[parts.length - 1] ?? "").split(":")[0]) ?? pageBg(theme);
  };

  const seen = new Set();
  const failures = [];
  const unresolved = [];
  let checked = 0;
  const note = (where, selector, why) => {
    const key = `${where}|${why}`;
    if (!seen.has(key)) {
      seen.add(key);
      unresolved.push({ where, selector, why });
    }
  };
  const check = (where, selector, theme, fg, bg) => {
    const key = `${where}|${fg}|${bg}`;
    if (seen.has(key)) return;
    seen.add(key);
    let back = parseColor(bg);
    let shown = bg;
    if (back.alpha < 1) {
      const page = pageBg(theme);
      if (!page)
        return note(where, selector, `translucent fill ${bg} with no page background to sit on`);
      back = over(back, page);
      shown = `${bg} over ${page}`;
    }
    const r = contrastRatio(fg, back);
    checked++;
    if (r < NORMAL) failures.push({ where, selector, theme, fg, bg: shown, ratio: r });
  };

  for (const rule of rules) {
    const fgDecl = decl(rule, "color");
    const bgDecl = decl(rule, "background-color", "background");
    if (!fgDecl && !bgDecl) continue;
    const where = `${rule.file}:${(fgDecl ?? bgDecl).line}`;
    const texty = rule.decls.some((d) => TEXTISH.includes(d.prop));
    for (const theme of themesFor(rule)) {
      const fg = colorIn(fgDecl?.value, theme);
      const bg = colorIn(bgDecl?.value, theme);
      if (bgDecl && !bg) {
        const v = resolveVars(bgDecl.value, vars, theme);
        if (/gradient\(|url\(/.test(v) && (fgDecl || texty))
          note(where, rule.selector, "text over a gradient or image: check both ends by hand");
        else if (/var\(/.test(v))
          note(where, rule.selector, `unresolved ${v.match(/var\([^)]*\)/)[0]}`);
        continue;
      }
      if (fgDecl && !fg) {
        const v = resolveVars(fgDecl.value, vars, theme);
        if (/var\(/.test(v)) note(where, rule.selector, `unresolved ${v.match(/var\([^)]*\)/)[0]}`);
        continue;
      }
      if (bg && !fg) {
        if (texty && !rule.selector.includes("::"))
          note(where, rule.selector, "styles text and sets a background but no color");
        continue;
      }
      if (!fg) continue;
      const back = bg ?? nearest(rule.selector, theme);
      if (!back) {
        note(where, rule.selector, "sets color with no resolvable background");
        continue;
      }
      check(where, rule.selector + (theme === "base" ? "" : ` (${theme})`), theme, fg, back);
    }
  }

  // Tailwind: a class string that sets both a text and a background colour.
  for (const s of tw) {
    const classes = s.value.split(/\s+/).filter((c) => !c.includes(":"));
    const pick = (prefix) => {
      for (const c of classes.slice().reverse()) {
        if (!c.startsWith(prefix)) continue;
        const name = c.slice(prefix.length);
        const arb = name.match(/^\[(.+)\]$/)?.[1]?.replace(/_/g, " ");
        const color = arb ? (parseColor(arb) ? arb : null) : twColor(name);
        if (color) return color;
      }
      return null;
    };
    const fg = pick("text-");
    const bg = pick("bg-");
    if (fg && bg) check(`${s.file}:${s.line}`, `class="${s.value.slice(0, 40)}"`, "base", fg, bg);
  }

  const lines = [];
  for (const f of failures) {
    const tag = f.ratio >= LARGE ? "FAIL normal" : "FAIL normal, FAIL large";
    lines.push(`[${tag}] ${f.where}  ${f.selector.slice(0, 60)}`);
    lines.push(`            ${f.fg} on ${f.bg} = ${formatRatio(f.ratio)}`);
  }
  lines.push(
    `contrast: ${checked} pair(s) checked, ${failures.length} below 4.5:1, ${unresolved.length} unresolved (not checked)`,
  );
  for (const u of unresolved.slice(0, 15))
    lines.push(`  unresolved ${u.where}  ${u.selector.slice(0, 40)}: ${u.why}`);
  if (unresolved.length > 15) lines.push(`  … and ${unresolved.length - 15} more`);
  return { code: failures.length ? 1 : 0, lines, checked, failures, unresolved };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  let result;
  if (args[0] === "--scan") {
    if (args.length < 2) result = { code: 2, lines: ["--scan needs at least one file"] };
    else {
      try {
        result = scan(args.slice(1));
      } catch (error) {
        result = { code: 2, lines: [`error: ${error.message}`] };
      }
    }
  } else result = pairMode(args);
  console.log(result.lines.join("\n"));
  process.exitCode = result.code;
}
