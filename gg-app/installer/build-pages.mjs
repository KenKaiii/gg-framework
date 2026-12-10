// Renders the installer art from the Studio's own sources (see studio-art.mjs).
// "Power on": a dim dot-matrix board, a signal of beads running from GG Coder
// into Applications and landing in heat, the board lighting up around
// Applications, and one of Play's dot critters waiting in the corner.
//
// Run from the repo root (tsx lets this script import the app's TypeScript):
//   node_modules/.bin/tsx gg-app/installer/build-pages.mjs   → installer/*.png
//   pnpm --filter gg-app installer:art                        → out/ assets
//
// Needs Playwright's Chromium (a repo-root dev dependency). Every page is drawn
// at 2× and downscaled (NSIS) or tagged 144 DPI (DMG) by build-art.mjs.

import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { beadGradient, dotCritterSvg, studioPalette, tintRgb } from "./studio-art.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const { dark, light } = studioPalette();
const SKY = tintRgb("sky");
const HEAT = dark.heat
  .replace("#", "")
  .match(/../g)
  .map((h) => parseInt(h, 16))
  .join(",");
// The app icon's critter: round body, cat ears, in Play's sky tint.
const CAT = { body: "round", ears: "cat", eyes: "normal", tint: "sky" };

const f = (n) => +n.toFixed(2);
const bead = (x, y, r, id, op = 1) =>
  `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="url(#${id})"${op < 1 ? ` opacity="${f(op)}"` : ""}/>`;

/** The dim board (a dot every `step`) and its lit band round (cx, cy): r0..r1 of `reach`. */
const board = (w, h, step, cx, cy, reach) => `
  <pattern id="led" width="${step}" height="${step}" patternUnits="userSpaceOnUse">
    <circle cx="${step / 2}" cy="${step / 2}" r="${f(step * 0.16)}" fill="#c9d1dc" opacity=".09"/></pattern>
  <pattern id="lit" width="${step}" height="${step}" patternUnits="userSpaceOnUse">
    <circle cx="${step / 2}" cy="${step / 2}" r="${f(step * 0.3)}" fill="url(#sky)"/></pattern>
  <radialGradient id="band"><stop offset=".52" stop-color="#fff" stop-opacity="0"/>
    <stop offset=".58" stop-color="#fff" stop-opacity=".85"/><stop offset=".9" stop-color="#fff" stop-opacity="0"/></radialGradient>
  <mask id="lit-mask"><circle cx="${cx}" cy="${cy}" r="${reach}" fill="url(#band)"/></mask>
  <rect width="${w}" height="${h}" fill="url(#led)"/>
  <rect width="${w}" height="${h}" fill="url(#lit)" mask="url(#lit-mask)"/>`;

/** The signal: beads brightening along a line, the last ones landed in heat. */
function signal(x0, x1, y, n, r0, r1, op0) {
  let out = "";
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    out += bead(
      x0 + (x1 - x0) * t,
      y,
      r0 + (r1 - r0) * t,
      t > 0.86 ? "heat" : "sky",
      op0 + (1 - op0) * t,
    );
  }
  return out;
}

const critterInks = (bg) => ({ bead: "sky", eye: bg, catchlight: dark.bright });

/** A page: an SVG drawn in 1× units, rendered at 2× (width × height px). */
const page = (width, height, bg, body) => `<!doctype html><html><head><meta charset="utf-8">
<style>* { margin: 0; padding: 0; } html, body { width: ${width}px; height: ${height}px; overflow: hidden; background: ${bg}; } svg { display: block; }</style>
</head><body><svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width / 2} ${height / 2}">
<defs>${beadGradient("sky", SKY)}${beadGradient("heat", HEAT)}</defs>
<rect width="100%" height="100%" fill="${bg}"/>${body}</svg></body></html>`;

/**
 * macOS DMG window: 660×400pt, rendered 1320×800.
 *
 * Finder draws the two 128pt icons centred at (180,170) and (480,170) and
 * their 16pt labels just below, in BLACK, which nothing can recolour. So each
 * label gets a --bright name plate (measured in a real DMG window: plate top
 * 239.5pt, label baseline ~259.5pt), and the art keeps clear of both. The
 * title bar comes out of the 400pt height, so Finder shows only the top
 * ~368pt: the critter stands above that.
 */
function dmg() {
  const plates = [180, 480]
    .map(
      (x) =>
        `<rect x="${x - 62}" y="239.5" width="124" height="29" rx="12" fill="${dark.bright}"/>`,
    )
    .join("");
  return page(
    1320,
    800,
    dark.glass,
    board(660, 400, 12, 480, 170, 210) +
      signal(258, 390, 170, 12, 2.6, 3.7, 0.3) +
      plates +
      dotCritterSvg(CAT, 74, 350, 56, critterInks(dark.glass)),
  );
}

/** NSIS Welcome/Finish sidebar: 164×314, rendered 328×628. */
function sidebar() {
  return page(
    328,
    628,
    dark.glass,
    board(164, 314, 10, 82, 150, 130) + dotCritterSvg(CAT, 82, 186, 72, critterInks(dark.glass)),
  );
}

/** NSIS page header: 150×57, rendered 300×114, on NSIS's white header bar, so light. */
function header() {
  let run = "";
  for (let x = 10; x <= 94; x += 7) {
    const t = (x - 10) / 84;
    run += bead(x, 30, 1.4 + t * 0.9, t > 0.85 ? "heat" : "sky", 0.2 + 0.8 * t);
  }
  return page(
    300,
    114,
    light.glass,
    run + dotCritterSvg(CAT, 124, 54, 44, critterInks(dark.glass)),
  );
}

async function main() {
  const pages = [
    ["dmg-background", dmg(), 1320, 800],
    ["nsis-sidebar", sidebar(), 328, 628],
    ["nsis-header", header(), 300, 114],
  ];
  const browser = await chromium.launch();
  try {
    for (const [name, html, width, height] of pages) {
      const tab = await browser.newPage({ viewport: { width, height } });
      await tab.setContent(html, { waitUntil: "load" });
      await tab.screenshot({ path: join(here, `${name}.png`) });
      await tab.close();
      console.log(`rendered ${name}.png (${width}×${height})`);
    }
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
