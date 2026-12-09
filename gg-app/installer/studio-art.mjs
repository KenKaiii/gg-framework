// The Studio sources the installer art is drawn from, so the installer can't
// drift from the app: palette tokens parsed from App.css, the ASCII ground,
// its hash and the critter silhouettes. Imported by build-pages.mjs (through
// tsx) and by src/installer-art.test.ts.

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { asciiHash, groundText } from "../src/ascii-ground.ts";
import { paintSilhouette, silhouetteFor } from "../src/critter-silhouette.ts";

const src = join(dirname(fileURLToPath(import.meta.url)), "..", "src");

export const APP_CSS = join(src, "App.css");
/** The wordmark's FIGlet font: "Delta Corps Priest 1" by CoSMiC cHiLD, via figlet.js. */
export const WORDMARK_FONT = join(
  dirname(fileURLToPath(import.meta.url)),
  "fonts",
  "delta-corps-priest-1.flf",
);
export const CASCADIA = join(src, "assets", "fonts", "cascadia-code", "CascadiaCode-Regular.woff2");

/** Tokens each palette must define as a literal colour. */
export const DARK_TOKENS = [
  "glass",
  "bright",
  "on-bright",
  "critter",
  "text-secondary",
  "text-dim",
];
export const LIGHT_TOKENS = ["glass", "bright", "text-secondary"];

const DARK_SELECTOR = /^:root(\s*,\s*:root\[data-theme="dark"\])?$/;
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

/** The dark and light Studio palettes and the UI sans stack, from App.css text. */
export function studioPalette(css = readFileSync(APP_CSS, "utf8")) {
  const dark = declarations(css, DARK_SELECTOR);
  const light = { ...dark, ...declarations(css, LIGHT_SELECTOR) };
  if (!dark.sans) throw new Error("App.css: --sans missing");
  return {
    dark: pick(dark, DARK_TOKENS, "dark"),
    light: pick(light, LIGHT_TOKENS, "light"),
    sans: dark.sans,
  };
}

export { asciiHash, groundText };

/** The bundled Cascadia Code woff2, base64, for an @font-face data URL. */
export function cascadiaBase64() {
  return readFileSync(CASCADIA).toString("base64");
}

/**
 * A critter silhouette as an SVG data URL, `size` px square, standing on the
 * box's floor: paintSilhouette draws into a recording context, so the marks
 * are exactly the ones the app paints on canvas.
 */
export function silhouetteSvg(id, size, color) {
  const rects = [];
  const g = {
    fillStyle: "",
    fillRect(x, y, w, h) {
      rects.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${this.fillStyle}"/>`);
    },
  };
  paintSilhouette(g, silhouetteFor(id), 0, size, color, "bottom");
  if (rects.length === 0) throw new Error(`critter "${id}" painted nothing`);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" ` +
    `viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges">${rects.join("")}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/** A FIGlet font's printable ASCII glyphs, each as `height` rows. */
function loadFiglet(path) {
  const lines = readFileSync(path, "utf8").split(/\r?\n/);
  const head = lines[0].split(" ");
  if (!head[0].startsWith("flf2a")) throw new Error(`${path}: not a FIGlet font`);
  const hardblank = head[0][5];
  const height = Number(head[1]);
  let at = 1 + Number(head[5]);
  const glyphs = new Map();
  for (let code = 32; code <= 126; code++) {
    const rows = lines.slice(at, at + height);
    if (rows.length < height) throw new Error(`${path}: glyph ${code} is cut short`);
    const end = rows[0].at(-1);
    glyphs.set(
      code,
      rows.map((r) => r.replace(new RegExp(`\\${end}+$`), "")),
    );
    at += height;
  }
  return { hardblank, height, glyphs };
}

/**
 * `text` in the wordmark font, letters slid together until they touch (the
 * font's own layout: horizontal fitting, no smushing).
 */
export function figletText(text, path = WORDMARK_FONT) {
  const { hardblank, height, glyphs } = loadFiglet(path);
  let out = null;
  for (const ch of text) {
    const glyph = glyphs.get(ch.codePointAt(0));
    if (!glyph) throw new Error(`wordmark font has no "${ch}"`);
    if (!out) {
      out = [...glyph];
      continue;
    }
    const width = Math.max(...out.map((r) => r.length));
    const left = out.map((r) => r.padEnd(width));
    let gap = Infinity;
    for (let y = 0; y < height; y++) {
      gap = Math.min(
        gap,
        left[y].length - left[y].trimEnd().length + glyph[y].length - glyph[y].trimStart().length,
      );
    }
    out = left.map((r, y) => {
      let joined = r.slice(0, width - gap);
      for (let x = 0; x < gap; x++) {
        const a = r[width - gap + x];
        joined += a !== " " ? a : (glyph[y][x] ?? " ");
      }
      return joined + glyph[y].slice(gap);
    });
  }
  return (out ?? []).map((r) => r.replaceAll(hardblank, " ").trimEnd()).join("\n");
}
