// Renders the installer art pages from the Studio's own sources (see
// studio-art.mjs). Installers only show still images, so nothing here is a
// frozen animation: it's a still ASCII scene made for a still. Critters perch
// on floating islands of the app's ASCII ground or hover, an ASCII dither
// gathers in the corners, and the centre stays clear for the icons.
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
import {
  asciiHash,
  cascadiaBase64,
  figletText,
  groundText,
  silhouetteSvg,
  studioPalette,
} from "./studio-art.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const { dark, light, sans } = studioPalette();
const cascadia = cascadiaBase64();

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

/** A block of ASCII art whose cell is `cw` px wide (sized in-page, like asciiStyle). */
const ascii = (text, cw, color, style = "", lh = "") =>
  `<pre class="ascii" data-cw="${cw}"${lh ? ` data-lh="${lh}"` : ""} ` +
  `style="color:${color};${style}">${esc(text)}</pre>`;

/** The wordmark: "GG Coder" in Delta Corps Priest 1, lit like Home's hero words. */
const wordmark = (text, cw, color) =>
  ascii(figletText(text), cw, color, `text-shadow:${cw / 10}px 0 currentColor`);

/**
 * One critter, centred on `x` with its feet on `y`. Walkers stand on a floating
 * island of ASCII ground `island` cells wide; fliers (no island) hover. Dimmer
 * `alpha` sits it further back, like the app's resting marks (0.62).
 */
function critter(p, { id, x, y, size, island = 0, cw = 10, flip = false, alpha = 1 }) {
  const box =
    `<img src="${silhouetteSvg(id, size, p.critter)}" class="abs" style="left:${x - size / 2}px;` +
    `top:${y - size}px;width:${size}px;height:${size}px;opacity:${alpha};` +
    `${flip ? "transform:scaleX(-1);" : ""}">`;
  if (!island) return box;
  const ground = ascii(
    groundText(island),
    cw,
    p["text-dim"],
    `position:absolute;left:${x - (island * cw) / 2}px;top:${y - cw / 4}px;opacity:${alpha}`,
  );
  return box + ground;
}

/** Loose glyphs (sparkles, motes) at fixed points: [x, y, glyph, cell]. */
const motes = (p, list) =>
  list
    .map(([x, y, g, cw = 10]) =>
      ascii(g, cw, p["text-secondary"], `position:absolute;left:${x}px;top:${y}px`),
    )
    .join("");

/**
 * A full-bleed ASCII dither that thickens toward the given corners and fades
 * to nothing within `reach` px of them, hashed like the app's ground so it
 * never changes between renders.
 */
function dither(p, width, height, corners, { cw = 10, lh = 20, reach = 360 } = {}) {
  const ramp = "   ··.:";
  const cols = Math.ceil(width / cw);
  const rows = Math.ceil(height / lh);
  const lines = [];
  for (let r = 0; r < rows; r++) {
    let line = "";
    for (let c = 0; c < cols; c++) {
      const px = (c + 0.5) * cw;
      const py = (r + 0.5) * lh;
      let k = 0;
      for (const [cx, cy] of corners) {
        k = Math.max(k, 1 - Math.hypot(px - cx, py - cy) / reach);
      }
      k = k > 0 ? Math.min(0.999, k * 1.15 + (asciiHash(c * 5 + 1, r * 11 + 2) - 0.5) * 0.45) : 0;
      line += k > 0 ? (ramp[Math.floor(k * ramp.length)] ?? " ") : " ";
    }
    lines.push(line.trimEnd());
  }
  return ascii(
    lines.join("\n"),
    cw,
    p["text-dim"],
    "position:absolute;left:0;top:0;opacity:0.7",
    lh,
  );
}

const page = (width, height, background, body) => `<!doctype html><html><head><meta charset="utf-8">
<style>
@font-face { font-family: "Cascadia Code"; src: url(data:font/woff2;base64,${cascadia}) format("woff2"); font-display: block; }
* { margin: 0; padding: 0; box-sizing: border-box; }
html, body { width: ${width}px; height: ${height}px; overflow: hidden; background: ${background}; }
body { font-family: ${sans}; -webkit-font-smoothing: antialiased; }
.ascii { font-family: "Cascadia Code", monospace; white-space: pre; }
.abs { position: absolute; }
.row { position: absolute; left: 0; right: 0; display: flex; justify-content: center; }
img { display: block; }
</style></head><body>${body}
<script>
// asciiMetrics (src/ascii-metrics.ts): the font size that makes one cell
// exactly cw px wide, and a line height no taller than a full block.
document.fonts.load('100px "Cascadia Code"').then(() => document.fonts.ready).then(() => {
  const g = document.createElement("canvas").getContext("2d");
  g.font = '100px "Cascadia Code"';
  const adv = g.measureText("M".repeat(10)).width / 1000;
  const m = g.measureText("█");
  const ink = (m.actualBoundingBoxAscent + m.actualBoundingBoxDescent) / 100;
  for (const el of document.querySelectorAll("[data-cw]")) {
    const size = Number(el.dataset.cw) / adv;
    el.style.fontSize = size + "px";
    el.style.lineHeight = (el.dataset.lh || Math.max(4, Math.floor(ink * size))) + "px";
  }
  document.body.dataset.ready = String(document.fonts.check('12px "Cascadia Code"'));
});
</script></body></html>`;

/**
 * macOS DMG window: 1320×800 (2× of the 660×400 window).
 *
 * Finder draws the two 128pt icons centred at (180,170) and (480,170) — at 2×
 * (360,340) and (960,340), spanning y 212–468 — and their 16pt labels just
 * below, in BLACK, which nothing can recolour. So each label gets a --bright
 * name plate (a Studio main key) to sit on, and the art keeps clear of both.
 * The plates sit at y 479, centred on where Finder draws the label (measured
 * in a real DMG window: cap tops at 496, baselines at 519).
 * The window's title bar (28–32pt) comes out of the 400pt height, so Finder
 * shows only the top ~368pt (736px) of this image: keep the art above that.
 */
function dmg() {
  const W = 1320;
  const H = 800;
  const SEEN = 736;
  const plates = [360, 960]
    .map(
      (x) =>
        `<div class="abs" style="left:${x - 124}px;top:479px;width:248px;height:58px;` +
        `border-radius:24px;background:${dark.bright}"></div>`,
    )
    .join("");
  const crew = [
    // Left edge, top to bottom.
    { id: "owl", x: 112, y: 214, size: 72, island: 14 },
    { id: "bee", x: 136, y: 380, size: 45, alpha: 0.62 },
    { id: "frog", x: 116, y: 640, size: 63, island: 16 },
    // Right edge.
    { id: "cat", x: 1206, y: 206, size: 72, island: 14, flip: true },
    { id: "ghost", x: 1196, y: 396, size: 54, alpha: 0.62 },
    { id: "fox", x: 1200, y: 644, size: 72, island: 18, flip: true },
    // Along the bottom, clear of the name plates.
    { id: "robot", x: 452, y: 680, size: 63, island: 16 },
    { id: "alien", x: 660, y: 622, size: 45, alpha: 0.62 },
    { id: "slime", x: 870, y: 684, size: 54, island: 14 },
  ];
  return page(
    W,
    H,
    dark.glass,
    `${dither(dark, W, H, [
      [0, 0],
      [W, 0],
      [0, SEEN],
      [W, SEEN],
    ])}
    <div class="row" style="top:36px">${wordmark("GG Coder", 6, dark.bright)}</div>
    <div class="row" style="top:150px;color:${dark["text-secondary"]};font-size:28px;
      line-height:1.3">Drag GG Coder into Applications</div>
    ${plates}
    <div class="row" style="top:212px;height:256px;align-items:center">
      ${ascii(DRAG_ARROW, 10, dark.bright)}</div>
    ${crew.map((c) => critter(dark, c)).join("")}
    ${motes(dark, [
      [180, 336, "+"],
      [112, 318, "·"],
      [1132, 356, "*"],
      [1246, 314, "·"],
      [708, 582, "+"],
      [604, 600, "·"],
      [300, 120, "·"],
      [1020, 110, "+"],
    ])}`,
  );
}

/** The drag arrow between the two icons: a dashed block shaft into a solid head. */
const DRAG_ARROW = [
  "                   █▄",
  "                   ███▄",
  "▄▄▄  ▄▄▄  ▄▄▄  ▄▄▄ █████▄",
  "▀▀▀  ▀▀▀  ▀▀▀  ▀▀▀ █████▀",
  "                   ███▀",
  "                   █▀",
].join("\n");

/** NSIS Welcome/Finish sidebar: 328×628 (2× of 164×314). */
function sidebar() {
  const W = 328;
  const H = 628;
  const crew = [
    { id: "owl", x: 84, y: 168, size: 54, island: 12, cw: 8 },
    { id: "bee", x: 246, y: 112, size: 36, alpha: 0.62 },
    { id: "ghost", x: 166, y: 514, size: 36, alpha: 0.62 },
    { id: "frog", x: 72, y: 584, size: 54, island: 13, cw: 8 },
    { id: "robot", x: 254, y: 588, size: 54, island: 13, cw: 8, flip: true },
  ];
  return page(
    W,
    H,
    dark.glass,
    `${dither(
      dark,
      W,
      H,
      [
        [0, 0],
        [W, 0],
        [0, H],
        [W, H],
      ],
      { cw: 8, lh: 16, reach: 210 },
    )}
    <div class="row" style="top:262px">${wordmark("GG Coder", 3.25, dark.bright)}</div>
    <div class="row" style="top:338px;color:${dark["text-secondary"]};font-size:20px;
      line-height:1.3">Because speed does matter</div>
    ${crew.map((c) => critter(dark, c)).join("")}
    ${motes(dark, [
      [214, 132, "+", 8],
      [282, 70, "·", 8],
      [196, 478, "·", 8],
      [132, 494, "+", 8],
    ])}`,
  );
}

/**
 * NSIS page header: 300×114 (2× of 150×57), drawn at the left of NSIS's
 * white header bar, so light. Only the wordmark: at this size anything else
 * would crowd it.
 */
function header() {
  const W = 300;
  const H = 114;
  return page(
    W,
    H,
    light.glass,
    `<div class="abs" style="inset:0;display:flex;align-items:center;justify-content:center">${wordmark("GG Coder", 3, light.bright)}</div>`,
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
      await tab.waitForFunction(() => document.body.dataset.ready !== undefined);
      if ((await tab.evaluate(() => document.body.dataset.ready)) !== "true")
        throw new Error(`${name}: Cascadia Code did not load`);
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
