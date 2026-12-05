#!/usr/bin/env node
// Flags the default look in CSS, HTML, JSX/TSX, Vue, Svelte and Astro. No dependencies.
//   node slop-lint.mjs <files or folders…> [--json]
// FAIL: floor breaks. REFLEX: spent defaults; fix them or keep one with a reason:
//   /* ui-design: keep <rule> — <reason> */   (also inside {/* */} or <!-- -->)
// A keep applies to that rule in its file; palette rules accept a keep in any scanned file.
// Exit 1 on any FAIL or unkept REFLEX.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  parseColor,
  toOklch,
  toHex,
  deltaE,
  hueDistance,
  COLOR_FN,
  NAMED_COLORS,
} from "./color.mjs";
import {
  cssOf,
  parseRules,
  collectVars,
  resolveVars,
  firstColor,
  themeOf,
  decl,
  isMarkup,
  classStrings,
  twColor,
  TW_NEUTRALS,
  lineAt,
} from "./css.mjs";

export const RULES = {
  "focus-visible": [
    "FAIL",
    "interactive elements but no :focus-visible style in these files (include the stylesheet that defines it)",
  ],
  "reduced-motion": ["FAIL", "animation with no prefers-reduced-motion fallback"],
  "outline-none": ["FAIL", "outline removed with no :focus-visible replacement"],
  "literal-color": ["FAIL", "literal colour outside the token block; route it through a token"],
  "spent-accent": ["REFLEX", "the default Tailwind accent"],
  "purple-blue-gradient": ["REFLEX", "purple-to-blue gradient"],
  "cream-terracotta": ["REFLEX", "cream canvas with a terracotta accent"],
  "grey-white-blue": ["REFLEX", "cool-grey canvas, white cards and a blue accent"],
  "dark-neon": ["REFLEX", "near-black canvas with one neon accent"],
  "gradient-text": ["REFLEX", "gradient-filled text"],
  "glass-blur": ["REFLEX", "frosted-glass backdrop blur"],
  eyebrow: ["REFLEX", "uppercase tracked label (eyebrow)"],
  "emoji-icon": ["REFLEX", "emoji used as an icon or decoration"],
  "middot-join": ["REFLEX", "phrases joined with a middle dot or bullet"],
  "arrow-link": ["REFLEX", "arrow glued to a link or button label"],
  "italic-heading": ["REFLEX", "one italic word inside a heading"],
  "hover-lift": ["REFLEX", "hover moves or scales the element"],
  "transition-all": ["REFLEX", "transition on all properties"],
  "default-font": ["REFLEX", "default font"],
  "pure-surface": ["REFLEX", "pure #fff or #000 surface"],
  "tint-on-tint": ["REFLEX", "pale same-hue fill under saturated text (tint-on-tint badge)"],
};

const PALETTE_RULES = new Set([
  "cream-terracotta",
  "grey-white-blue",
  "dark-neon",
  "focus-visible",
  "reduced-motion",
]);

// Tailwind v3 hex and v4 OKLCH for blue, indigo, violet and sky 500–700.
// prettier-ignore
const SPENT = {
  "blue-500": ["#3b82f6"], "blue-600": ["#2563eb"], "blue-700": ["#1d4ed8"],
  "indigo-500": ["#6366f1"], "indigo-600": ["#4f46e5"], "indigo-700": ["#4338ca"],
  "violet-500": ["#8b5cf6"], "violet-600": ["#7c3aed"], "violet-700": ["#6d28d9"],
  "sky-500": ["#0ea5e9"], "sky-600": ["#0284c7"], "sky-700": ["#0369a1"],
};
for (const name of Object.keys(SPENT)) SPENT[name].push(twColor(name));
const SPENT_DELTA = 0.06;

export function spentMatch(color) {
  const c = typeof color === "string" ? parseColor(color) : color;
  if (!c || c.alpha < 0.5) return null;
  let best = null;
  for (const [name, anchors] of Object.entries(SPENT))
    for (const a of anchors) {
      const d = deltaE(c, a);
      if (d <= SPENT_DELTA && (!best || d < best.d)) best = { name, d };
    }
  return best?.name ?? null;
}

const DEFAULT_FONTS = new Set([
  "inter",
  "roboto",
  "arial",
  "helvetica",
  "helvetica neue",
  "open sans",
  "poppins",
  "montserrat",
  "lato",
  "space grotesk",
  "system-ui",
  "-apple-system",
  "blinkmacsystemfont",
  "segoe ui",
  "sans-serif",
  "ui-sans-serif",
]);
const firstFamily = (value) =>
  value
    .split(",")[0]
    .trim()
    .replace(/^["']|["']$/g, "")
    .toLowerCase();

const CANVAS_VAR =
  /^--(?:color-)?(?:bg|background|canvas|paper|page|base)(?:-(?:0|1|base|default|page|primary))?$/;
const SURFACE_VAR =
  /^--(?:color-)?(?:bg|background|canvas|paper|page|surface|card|panel|base)(?:-[\w-]+)?$/;
const ROOTS = new Set([":root", "html", "body", "main", "#root", "#app", ".app"]);
const COLORISH =
  /^(?:color|background(?:-color)?|border(?:-[a-z-]+)?-color|border(?:-(?:top|right|bottom|left|block|inline)(?:-(?:start|end))?)?|outline(?:-color)?|fill|stroke|caret-color|accent-color|text-decoration(?:-color)?|column-rule(?:-color)?|box-shadow|text-shadow|filter)$/;
const SHADOW = /^(?:box-shadow|text-shadow|filter)$/;
const TW_COLOR_CLASS =
  /^-?(?:bg|text|border(?:-[trblxyse])?|ring|ring-offset|outline|from|via|to|fill|stroke|decoration|accent|caret|divide|shadow|placeholder)-((?:[a-z]+-\d{2,3}|white|black)(?:\/[\w.[\]%]+)?)$/;
const EMOJI = /\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F/u;
const KEEP = /ui-design:\s*keep\s+([a-z-]+)\s*(?:—|–|--|-|:)\s*([^\n]*?)\s*(?:\*\/|-->|$)/gm;

const stripVariants = (cls) => cls.replace(/^(?:(?:\[[^\]]*\]|[^:[\]])+:)+/, "");
const variantsOf = (cls) => cls.slice(0, cls.length - stripVariants(cls).length);
const stripFns = (value) => value.replace(/var\((?:[^()]|\([^()]*\))*\)|url\([^)]*\)/gi, " ");

function blankMarkupNoise(text) {
  const blank = (m) => m.replace(/[^\n]/g, " ");
  return text
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, blank)
    .replace(/<!--[\s\S]*?-->/g, blank)
    .replace(/\/\*[\s\S]*?\*\//g, blank)
    .replace(/(^|[^:"'\\])\/\/[^\n]*/g, (m, pre) => pre + blank(m.slice(pre.length)));
}

function letterSpacingPositive(value) {
  const m = value.match(/^(-?[\d.]+)(em|rem|px)?/);
  if (!m) return false;
  const n = parseFloat(m[1]);
  return m[2] === "px" ? n >= 0.5 : n >= 0.03;
}

function implicitAll(value) {
  if (/var\(/.test(value)) return /(?:^|,)\s*all\b/.test(value);
  return value.split(/,(?![^(]*\))/).some((item) => {
    const first = item.trim().split(/\s+/)[0] ?? "";
    return (
      first === "all" ||
      /^(?:[\d.]+m?s|ease(?:-in|-out|-in-out)?|linear|step-start|step-end|cubic-bezier\(.*|steps\(.*)$/.test(
        first,
      )
    );
  });
}

function walk(path, out) {
  const st = statSync(path);
  if (st.isDirectory()) {
    for (const name of readdirSync(path).sort()) {
      if (/^(?:node_modules|dist|build|\.git|\.next|out|coverage|vendor)$/.test(name)) continue;
      const child = join(path, name);
      if (statSync(child).isDirectory()) walk(child, out);
      else if (/\.(?:css|scss|less|sass|html?|vue|svelte|astro|jsx|tsx)$/i.test(name))
        out.push(child);
    }
  } else out.push(path);
  return out;
}

export function lint(inputs, read = (f) => readFileSync(f, "utf8")) {
  const files = inputs.flatMap((p) => (read === lint.defaultRead ? walk(p, []) : [p]));
  const groups = new Map();
  const add = (file, line, rule, detail = "") => {
    const key = `${file}\0${rule}`;
    const g = groups.get(key) ?? { file, rule, lines: [], details: [] };
    g.lines.push(line);
    if (detail && !g.details.includes(detail)) g.details.push(detail);
    groups.set(key, g);
  };
  const keeps = new Map();
  const allRules = [];
  const sources = [];
  for (const file of files) {
    const raw = read(file);
    const fileKeeps = new Map();
    for (const m of raw.matchAll(KEEP)) {
      const reason = m[2].replace(/\*\/\s*\}?$/, "").trim();
      if (RULES[m[1]] && reason.length >= 3) fileKeeps.set(m[1], reason);
    }
    keeps.set(file, fileKeeps);
    const rules = parseRules(cssOf(file, raw), file);
    allRules.push(...rules);
    sources.push({ file, raw, rules, markup: isMarkup(file) });
  }
  const vars = collectVars(allRules);
  const colors = [];
  const noteColor = (color, file, line, kind) => {
    const c = parseColor(color);
    if (c) colors.push({ color, c, file, line, kind, lch: toOklch(c) });
  };
  let interactive = null;
  let hasFocusVisible = false;
  let motion = null;
  let hasReduced = false;
  const outlineNone = [];
  const canvas = { css: null, token: null, tw: null };
  const whites = [];

  for (const { file, raw, rules, markup } of sources) {
    if (
      /prefers-reduced-motion|useReducedMotion|reducedMotion=|motion-reduce:|motion-safe:/.test(raw)
    )
      hasReduced = true;
    if (/:focus-visible|focus-visible:/.test(raw)) hasFocusVisible = true;

    for (const rule of rules) {
      const theme = themeOf(rule);
      const sel = rule.selector;
      if (
        !interactive &&
        /(?:^|[\s,>+~(])(?:button|a|input|select|textarea|summary)(?![\w-])|\.btn|\[role=["']?button/.test(
          sel,
        )
      )
        interactive = { file, line: rule.line };
      if (/@keyframes/.test(rule.scope) && !motion) motion = { file, line: rule.line };
      const skipLiteral = /forced-colors|print|-ms-high-contrast/.test(rule.scope);
      for (const d of rule.decls) {
        const value = d.value;
        if (d.prop.startsWith("--")) {
          for (const m of value.matchAll(COLOR_FN)) noteColor(m[0], file, d.line, "token");
          if (NAMED_COLORS.has(value.toLowerCase())) noteColor(value, file, d.line, "token");
          const c = firstColor(resolveVars(value, vars, theme));
          if (theme === "base" && CANVAS_VAR.test(d.prop) && c && !canvas.token)
            canvas.token = { color: c, file, line: d.line };
          if (theme === "base" && SURFACE_VAR.test(d.prop) && c && isPure(c)) {
            add(file, d.line, "pure-surface", `${d.prop}: ${c}`);
            if (isWhite(c)) whites.push(c);
          }
          if (/^--font/.test(d.prop) && DEFAULT_FONTS.has(firstFamily(value)))
            add(file, d.line, "default-font", firstFamily(value));
          continue;
        }
        const resolved = resolveVars(value, vars, theme);
        // Literal colours outside token blocks.
        if (!skipLiteral && COLORISH.test(d.prop)) {
          const bare = stripFns(value);
          const literals = [...bare.matchAll(COLOR_FN)].map((m) => m[0]);
          if (!/color-mix\(/i.test(bare))
            for (const w of bare.split(/[\s,()/]+/))
              if (NAMED_COLORS.has(w.toLowerCase())) literals.push(w);
          for (const lit of literals) {
            const c = parseColor(lit);
            if (!c) continue;
            if (SHADOW.test(d.prop) && toOklch(c).C < 0.02) continue;
            add(file, d.line, "literal-color", lit);
          }
        }
        if (theme === "base" || theme === "light")
          for (const m of resolved.matchAll(COLOR_FN)) noteColor(m[0], file, d.line, "decl");
        if (/gradient\(/i.test(resolved) && purpleBlue(resolved))
          add(file, d.line, "purple-blue-gradient");
        if (/^(?:-webkit-)?background-clip$/.test(d.prop) && /text/.test(value))
          add(file, d.line, "gradient-text");
        if (/^(?:-webkit-)?backdrop-filter$/.test(d.prop) && /blur\(/.test(value))
          add(file, d.line, "glass-blur");
        if (
          /^transition(?:-property)?$/.test(d.prop) &&
          (d.prop === "transition" ? implicitAll(value) : /\ball\b/.test(value))
        )
          add(file, d.line, "transition-all");
        if (
          /:hover/.test(sel) &&
          ((d.prop === "transform" && /translate|scale\((?!1\))/.test(value)) ||
            d.prop === "translate" ||
            (d.prop === "scale" && value !== "1"))
        )
          add(file, d.line, "hover-lift");
        if (
          (d.prop === "font-family" || d.prop === "font") &&
          DEFAULT_FONTS.has(
            firstFamily(
              d.prop === "font" ? value.replace(/^.*?\d[\w.%]*(?:\/[\w.%]+)?\s+/, "") : resolved,
            ),
          )
        )
          add(file, d.line, "default-font", firstFamily(resolved));
        if (/^(?:animation|animation-name)$/.test(d.prop) && !/^none\b/.test(value) && !motion)
          motion = { file, line: d.line };
        if (
          /^outline(?:-style)?$/.test(d.prop) &&
          /^(?:none|0)(?:\s|$)/.test(value.trim()) &&
          !/:focus-visible/.test(sel)
        )
          outlineNone.push({ file, line: d.line, rule });
        if (
          (d.prop === "background" || d.prop === "background-color") &&
          (theme === "base" || theme === "light")
        ) {
          const c = firstColor(resolved);
          if (c && isPure(c)) {
            add(file, d.line, "pure-surface", c);
            if (isWhite(c)) whites.push(c);
          }
          const root = sel
            .split(",")
            .map((s) => s.trim())
            .find((s) => ROOTS.has(s));
          if (c && root && theme === "base" && !canvas.css)
            canvas.css = { color: c, file, line: d.line };
        }
      }
      const upper = decl(rule, "text-transform");
      const tracking = decl(rule, "letter-spacing");
      if (
        upper &&
        /uppercase/.test(upper.value) &&
        tracking &&
        letterSpacingPositive(tracking.value)
      )
        add(file, upper.line, "eyebrow");
      if (
        /\b(?:h[1-6]|title|heading|headline|hero)\b[^,]*\s(?:em|i|span)\s*$/.test(sel) &&
        /italic/.test(decl(rule, "font-style")?.value ?? "")
      )
        add(file, rule.line, "italic-heading");
      tintOnTint(rule, vars, theme, (line) => add(file, line, "tint-on-tint"));
    }

    if (!markup) continue;
    const content = blankMarkupNoise(raw);
    const at = (re, rule, detail) => {
      for (const m of content.matchAll(re))
        add(
          file,
          lineAt(content, m.index),
          rule,
          typeof detail === "function" ? detail(m) : detail,
        );
    };
    if (!interactive) {
      const m = content.match(/<(?:button|a|input|select|textarea|summary|Button|Link)\b/);
      if (m) interactive = { file, line: lineAt(content, m.index) };
    }
    if (!motion) {
      const m = content.match(
        /\bfrom\s+["'](?:framer-motion|motion\/react|motion)["']|\.animate\(\s*\[/,
      );
      if (m) motion = { file, line: lineAt(content, m.index) };
    }
    at(/\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F/gu, "emoji-icon", (m) => m[0]);
    at(/\S[ \u00a0]+(?:·|•|&middot;|&#183;|&bull;)[ \u00a0]+\S/g, "middot-join");
    at(
      /(?:→|↗|⟶|&rarr;|&#8594;|&#x2192;)[ \u00a0]*(?:<\/|["'`][ \t]*[}<)]|$)|[ \t]->[ \t]*<\/|<(?:ArrowRight|ArrowUpRight|ChevronRight|MoveRight)\b[^>]*\/>\s*<\/(?:a|button|Link|Button)>/gm,
      "arrow-link",
    );
    for (const m of content.matchAll(/<h([1-6])\b[^>]*>((?:(?!<\/h\1>)[\s\S]){0,600}?)<\/h\1>/gi))
      if (/<(?:em|i)\b|<span[^>]*\bitalic\b|font-style:\s*["']?italic/.test(m[2]))
        add(file, lineAt(content, m.index), "italic-heading");
    for (const m of content.matchAll(/fonts\.googleapis\.com\/css2?\?[^"'\s>]*/g))
      for (const f of m[0].matchAll(/family=([A-Za-z+]+)/g)) {
        const name = f[1].replace(/\+/g, " ").toLowerCase();
        if (DEFAULT_FONTS.has(name)) add(file, lineAt(content, m.index), "default-font", name);
      }
    for (const m of content.matchAll(
      /import\s*\{([^}]*)\}\s*from\s*["']next\/font\/google["']|from\s*["']@fontsource(?:-variable)?\/([\w-]+)/g,
    )) {
      const names = (m[1] ?? m[2])
        .split(/[\s,]+/)
        .map((n) => n.replace(/_/g, " ").replace(/-/g, " ").toLowerCase());
      for (const n of names)
        if (DEFAULT_FONTS.has(n)) add(file, lineAt(content, m.index), "default-font", n);
    }
    // Inline styles.
    for (const m of content.matchAll(/\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)'|\{\{([\s\S]*?)\}\})/g)) {
      const body = stripFns(m[1] ?? m[2] ?? m[3] ?? "");
      for (const c of body.matchAll(COLOR_FN))
        if (parseColor(c[0])) add(file, lineAt(content, m.index), "literal-color", c[0]);
    }
    const state = { outlineNone, whites, canvas, motion: null };
    for (const s of classStrings(content)) twChecks(s, file, add, noteColor, state);
    if (!motion && state.motion) motion = state.motion;
  }

  // Aggregate floor rules.
  if (interactive && !hasFocusVisible) add(interactive.file, interactive.line, "focus-visible");
  if (motion && !hasReduced) add(motion.file, motion.line, "reduced-motion");
  const replaced = allRules.some(
    (r) =>
      /:focus-visible/.test(r.selector) &&
      r.decls.some(
        (d) =>
          (/^outline/.test(d.prop) && !/^(?:none|0)\b/.test(d.value)) ||
          /^(?:box-shadow|border(?:-color)?)$/.test(d.prop),
      ),
  );
  for (const o of outlineNone) {
    if (o.tw ? o.tw : replaced || (o.rule && decl(o.rule, "box-shadow"))) continue;
    add(o.file, o.line, "outline-none");
  }

  // Spent accents.
  const spentHits = [];
  for (const col of colors) {
    const name = spentMatch(col.c);
    if (name) {
      spentHits.push(col);
      add(col.file, col.line, "spent-accent", `${col.color} ≈ ${name}`);
    }
  }

  // Palette-level clichés.
  const canvasHit = canvas.css ?? canvas.token ?? canvas.tw;
  const accents = colors.filter((x) => x.lch.C >= 0.09 && x.c.alpha >= 0.5);
  const palette = { canvas: null, accents: summarizeAccents(accents) };
  if (canvasHit) {
    const c = parseColor(canvasHit.color);
    const { L, C, h } = toOklch(c);
    palette.canvas = { color: canvasHit.color, hex: toHex(c), L, C, h };
    const at = (rule, detail) => add(canvasHit.file, canvasHit.line, rule, detail);
    if (L >= 0.92 && C >= 0.006 && C <= 0.06 && h >= 40 && h <= 110) {
      const terra = accents.find(
        (a) => a.lch.h >= 20 && a.lch.h <= 65 && a.lch.L >= 0.38 && a.lch.L <= 0.72,
      );
      if (terra) at("cream-terracotta", `${toHex(c)} + ${terra.color}`);
    }
    if (
      L >= 0.93 &&
      L < 0.995 &&
      (C < 0.004 || (C < 0.03 && h >= 200 && h <= 300)) &&
      whites.length &&
      spentHits.length
    )
      at("grey-white-blue", `${toHex(c)} + white + ${spentHits[0].color}`);
    if (L <= 0.22) {
      const neon = accents.filter((a) => a.lch.L >= 0.72 && a.lch.C >= 0.13);
      if (neon.length && neon.every((n) => hueDistance(n.lch.h, neon[0].lch.h) <= 40))
        at("dark-neon", `${toHex(c)} + ${neon[0].color}`);
    }
  }

  // Keeps, then output order.
  const allKeeps = new Map();
  for (const m of keeps.values()) for (const [k, v] of m) if (!allKeeps.has(k)) allKeeps.set(k, v);
  const findings = [...groups.values()].map((g) => {
    const [tier, message] = RULES[g.rule];
    const reason =
      tier === "REFLEX"
        ? (keeps.get(g.file)?.get(g.rule) ??
          (PALETTE_RULES.has(g.rule) ? allKeeps.get(g.rule) : undefined))
        : undefined;
    const lines = [...new Set(g.lines)].sort((a, b) => a - b);
    return {
      file: g.file,
      line: lines[0],
      lines,
      count: g.lines.length,
      rule: g.rule,
      tier,
      kept: Boolean(reason),
      reason,
      message,
      details: g.details,
    };
  });
  findings.sort(
    (a, b) =>
      (a.tier === b.tier ? 0 : a.tier === "FAIL" ? -1 : 1) ||
      a.file.localeCompare(b.file) ||
      a.line - b.line,
  );
  const fail = findings.filter((f) => f.tier === "FAIL").length;
  const reflex = findings.filter((f) => f.tier === "REFLEX").length;
  const kept = findings.filter((f) => f.kept).length;
  const summary = `slop-lint: ${fail} fail · ${reflex} reflex (${kept} kept) · ${files.length} files`;
  return {
    findings,
    fail,
    reflex,
    kept,
    files: files.length,
    summary,
    palette,
    code: fail || reflex > kept ? 1 : 0,
  };
}
lint.defaultRead = (f) => readFileSync(f, "utf8");

const isPure = (color) => {
  const c = parseColor(color);
  return c && c.alpha === 1 && [c.r, c.g, c.b].every((v) => v === c.r) && (c.r === 1 || c.r === 0);
};
const isWhite = (color) => isPure(color) && parseColor(color).r === 1;

function purpleBlue(value) {
  const hues = [...value.matchAll(COLOR_FN)]
    .map((m) => parseColor(m[0]))
    .filter(Boolean)
    .map(toOklch)
    .filter((x) => x.C >= 0.08);
  return hues.some((x) => x.h >= 280 && x.h <= 335) && hues.some((x) => x.h >= 195 && x.h < 280);
}

function tintOnTint(rule, vars, theme, report) {
  const bgDecl = decl(rule, "background-color", "background");
  const fgDecl = decl(rule, "color");
  if (!bgDecl || !fgDecl) return;
  const bgValue = resolveVars(bgDecl.value, vars, theme);
  const fg = parseColor(firstColor(resolveVars(fgDecl.value, vars, theme)) ?? "");
  if (!fg) return;
  const f = toOklch(fg);
  if (f.C < 0.08) return;
  let tint = null;
  const mix = bgValue.match(
    /color-mix\(\s*in\s+[\w-]+\s*,\s*([^,]+?)\s+(\d+)%\s*,\s*(?:transparent|white|#fff\b|#ffffff\b)/i,
  );
  if (mix && Number(mix[2]) <= 30) tint = parseColor(firstColor(mix[1]) ?? "");
  else {
    const b = parseColor(firstColor(bgValue) ?? "");
    if (b && (b.alpha <= 0.3 || (toOklch(b).L >= 0.9 && toOklch(b).C >= 0.02))) tint = b;
  }
  if (!tint) return;
  const t = toOklch(tint);
  if (t.C >= 0.02 && hueDistance(t.h, f.h) <= 30) report(bgDecl.line);
}

const PURPLES = new Set(["purple", "violet", "fuchsia", "indigo"]);
const BLUES = new Set(["blue", "sky", "cyan", "indigo"]);

function twChecks(s, file, add, noteColor, state) {
  const classes = s.value.split(/\s+/).filter(Boolean);
  const plain = classes.filter((c) => !variantsOf(c));
  const has = (re) => classes.some((c) => re.test(c));
  const line = s.line;
  const fromTo = { from: [], to: [] };
  let bgTint = null;
  let textHue = null;
  for (const cls of classes) {
    const base = stripVariants(cls);
    const variants = variantsOf(cls);
    const arb = base.match(
      /^-?(?:bg|text|border(?:-[trblxyse])?|ring|outline|from|via|to|fill|stroke|decoration|shadow|accent|caret|divide)-\[(.+)\]$/,
    );
    if (arb) {
      const v = arb[1].replace(/_/g, " ");
      if (!/^var\(|^--/.test(v) && parseColor(v)) {
        add(file, line, "literal-color", base);
        if (!variants) noteColor(v, file, line, "tw");
        if (/^bg-/.test(base) && isPure(v)) add(file, line, "pure-surface", base);
      }
    }
    const m = base.match(TW_COLOR_CLASS);
    if (m) {
      const color = twColor(m[1]);
      const [hue, shade] = m[1].split(/[-/]/);
      if (color && !variants.includes("dark:")) noteColor(color, file, line, "tw");
      if (/^(?:from|to|via)-/.test(base))
        fromTo[base.startsWith("from-") ? "from" : "to"].push(hue);
      if (
        !variants &&
        base.startsWith("bg-") &&
        !TW_NEUTRALS.has(hue) &&
        hue !== "white" &&
        hue !== "black"
      ) {
        const op = m[1].match(/\/(\d+)$/)?.[1];
        if (["50", "100", "200"].includes(shade) || (op && Number(op) <= 30)) bgTint = hue;
      }
      if (!variants && base.startsWith("text-") && !TW_NEUTRALS.has(hue) && Number(shade) >= 400)
        textHue = hue;
    }
  }
  if (bgTint && bgTint === textHue)
    add(file, line, "tint-on-tint", `bg-${bgTint} + text-${textHue}`);
  const pairs = [...fromTo.from, ...fromTo.to];
  if (
    pairs.some((h) => PURPLES.has(h)) &&
    pairs.some((h) => BLUES.has(h)) &&
    new Set(pairs).size > 1
  )
    add(file, line, "purple-blue-gradient");
  if (has(/(?:^|:)bg-clip-text$/)) add(file, line, "gradient-text");
  if (has(/(?:^|:)backdrop-blur(?:-|$)/)) add(file, line, "glass-blur");
  if (
    plain.includes("uppercase") &&
    plain.some((c) => /^tracking-(?:wide|wider|widest|\[(?!-))/.test(c))
  )
    add(file, line, "eyebrow");
  if (has(/^(?:group-)?hover:(?:-?translate-[xy]-|scale-(?!100\b))/)) add(file, line, "hover-lift");
  if (has(/(?:^|:)transition-all$/)) add(file, line, "transition-all");
  if (!state.motion && has(/(?:^|:)animate-(?!none$)/)) state.motion = { file, line };
  if (plain.includes("bg-white") || plain.includes("bg-black")) {
    add(file, line, "pure-surface", plain.includes("bg-white") ? "bg-white" : "bg-black");
    if (plain.includes("bg-white")) state.whites.push("#fff");
  }
  if (has(/(?:^|:)outline-(?:none|hidden)$/))
    state.outlineNone.push({
      file,
      line,
      tw: classes.some((c) =>
        /^focus(?:-visible)?:(?:ring|outline-(?!none|hidden)|shadow|border)/.test(c),
      ),
    });
  if (
    !state.canvas.tw &&
    (/<(?:body|html|main)\b[^>]*$/.test(s.before ?? "") ||
      plain.some((c) => /^min-h-(?:screen|dvh|svh)$/.test(c)))
  ) {
    const bg = plain
      .map((c) => c.match(/^bg-((?:[a-z]+-\d{2,3})|white|black)$/)?.[1])
      .find(Boolean);
    if (bg) state.canvas.tw = { color: twColor(bg), file, line };
  }
}

function summarizeAccents(accents) {
  const byHex = new Map();
  for (const a of accents) {
    const hex = toHex(a.c);
    const e = byHex.get(hex) ?? { hex, L: a.lch.L, C: a.lch.C, h: a.lch.h, count: 0 };
    e.count++;
    byHex.set(hex, e);
  }
  return [...byHex.values()].sort((a, b) => b.count - a.count || b.C - a.C);
}

function format(result) {
  const out = [];
  for (const f of result.findings) {
    const tag = f.kept ? "KEPT  " : f.tier === "FAIL" ? "FAIL  " : "REFLEX";
    const more =
      f.lines.length > 1
        ? ` (×${f.count}: lines ${f.lines.slice(0, 8).join(", ")}${f.lines.length > 8 ? ", …" : ""})`
        : "";
    const detail = f.details.length
      ? ` [${f.details.slice(0, 4).join("; ")}${f.details.length > 4 ? "; …" : ""}]`
      : "";
    out.push(
      `${tag} ${f.file}:${f.line}  ${f.rule}  ${f.message}${detail}${more}${f.kept ? ` — kept: ${f.reason}` : ""}`,
    );
  }
  out.push(result.summary);
  return out.join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const json = args.includes("--json");
  const inputs = args.filter((a) => a !== "--json");
  if (!inputs.length) {
    console.log("usage: node slop-lint.mjs <files or folders…> [--json]");
    process.exitCode = 2;
  } else {
    try {
      const result = lint(inputs, lint.defaultRead);
      console.log(json ? JSON.stringify(result, null, 2) : format(result));
      process.exitCode = result.code;
    } catch (error) {
      console.log(`error: ${error.message}`);
      process.exitCode = 2;
    }
  }
}
