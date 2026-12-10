// The Studio sources the installer art is drawn from, so the installer can't
// drift from the app: palette tokens parsed from App.css and the dot-matrix
// critters from dot-critter.ts. Imported by build-pages.mjs (through tsx) and
// by src/installer-art.test.ts.

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { GRID, TINT_FALLBACK, eyesFor, spriteFor } from "../src/dot-critter.ts";

const src = join(dirname(fileURLToPath(import.meta.url)), "..", "src");

export const APP_CSS = join(src, "App.css");

/** Tokens each palette must define as a literal colour. */
export const DARK_TOKENS = ["glass", "bright", "heat"];
export const LIGHT_TOKENS = ["glass"];

const DARK_SELECTOR = /^:root(\s*,\s*:root\[data-theme="dark"\])?$|^:root\[data-theme="dark"\]$/;
const LIGHT_SELECTOR = /^:root\[data-theme="light"\]$/;
const COLOUR = /^(#[0-9a-f]{3,8}|rgba?\([^)]*\))$/i;

/** Every top-level rule's declarations, merged per selector group (later wins). */
function declarations(css, selector) {
  const out = {};
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const m of plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!selector.test(m[1].trim())) continue;
    for (const d of m[2].matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)) out[d[1]] = d[2].trim();
  }
  return out;
}

function pick(all, tokens, theme) {
  const out = {};
  for (const t of tokens) {
    const v = all[t];
    if (!v || !COLOUR.test(v))
      throw new Error(`App.css ${theme} palette: --${t} missing or not a colour (${v})`);
    out[t] = v;
  }
  return out;
}

/** The dark and light Studio palettes, from App.css text. */
export function studioPalette(css = readFileSync(APP_CSS, "utf8")) {
  const dark = declarations(css, DARK_SELECTOR);
  const light = { ...dark, ...declarations(css, LIGHT_SELECTOR) };
  return { dark: pick(dark, DARK_TOKENS, "dark"), light: pick(light, LIGHT_TOKENS, "light") };
}

/** "r,g,b" of a critter tint, as Play draws it (dot-critter.ts). */
export const tintRgb = (tint) => {
  const rgb = TINT_FALLBACK[tint];
  if (!rgb) throw new Error(`no critter tint "${tint}"`);
  return rgb;
};

/**
 * A glass bead's radial gradient for an "r,g,b" ink: lifted toward white at the
 * top-left highlight, deepened at the rim, like dot-critter.ts's bead shading.
 */
export function beadGradient(id, rgb) {
  const [r, g, b] = rgb.split(",").map(Number);
  const mix = (k, w) =>
    "#" +
    [r, g, b]
      .map((v) =>
        Math.round(v * k + (255 - v * k) * w)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("");
  return (
    `<radialGradient id="${id}" cx=".36" cy=".32" r=".78"><stop offset="0" stop-color="${mix(1, 0.6)}"/>` +
    `<stop offset=".3" stop-color="${mix(1, 0.06)}"/><stop offset="1" stop-color="${mix(0.6, 0)}"/></radialGradient>`
  );
}

/**
 * A dot-matrix critter as SVG, feet at (x, y), `size` px tall: one bead per lit
 * cell of the app's own sprite, rim beads dimmer, eyes cut dark with a catchlight.
 */
export function dotCritterSvg(critter, x, y, size, { bead, eye, catchlight }) {
  const S = spriteFor(critter);
  const e = eyesFor(critter);
  const lit = (cx, cy) => cx >= 0 && cy >= 0 && cx < GRID && cy < GRID && S[cy * GRID + cx] === 1;
  const isEye = (cx, cy) =>
    cy >= e.row &&
    cy < e.row + e.h &&
    [e.left, e.left + e.w + e.gap].some((c0) => cx >= c0 && cx < c0 + e.w);
  const cell = size / GRID;
  const left = x - size / 2;
  const top = y - size * (15 / 16);
  const at = (c) => +(c * cell).toFixed(2);
  const r = +(cell * 0.42).toFixed(2);
  let out = "";
  for (let cy = 0; cy < GRID; cy++)
    for (let cx = 0; cx < GRID; cx++) {
      if (!lit(cx, cy)) continue;
      const px = at(cx + 0.5);
      const py = at(cy + 0.5);
      if (isEye(cx, cy)) {
        out += `<circle cx="${px}" cy="${py}" r="${+(cell * 0.44).toFixed(2)}" fill="${eye}"/>`;
        if (cy === e.row && !isEye(cx - 1, cy))
          out += `<circle cx="${px}" cy="${py}" r="${+(cell * 0.22).toFixed(2)}" fill="${catchlight}"/>`;
        continue;
      }
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) n += lit(cx + dx, cy + dy);
      out += `<circle cx="${px}" cy="${py}" r="${r}" fill="url(#${bead})"${n < 7 ? ' opacity=".74"' : ""}/>`;
    }
  return `<g transform="translate(${+left.toFixed(2)} ${+top.toFixed(2)})">${out}</g>`;
}
