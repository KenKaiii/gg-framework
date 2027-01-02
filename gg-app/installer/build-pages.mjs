// Render the native installers at 2×. Finder and Windows supply all localised text.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { ICON_GRID, ICONS } from "../src/icons.ts";
import { BG as sky } from "../scripts/build-icons.mjs";
import { installerImages, studioPalette } from "./studio-art.mjs";

const config = JSON.parse(readFileSync(new URL("../src-tauri/tauri.conf.json", import.meta.url)));
const { windowSize, appPosition, applicationFolderPosition } = config.bundle.macOS.dmg;
const { dark, light } = studioPalette();
const { wave, face } = installerImages();
const midpoint = (appPosition.x + applicationFolderPosition.x) / 2;

const style = `<style>
  :root {
    --paper: ${light["surface-3"]};
    --ink: ${dark.glass};
    --grid: ${light["dot-grid"]};
    --sky: ${sky};
    --canvas: color-mix(in srgb, var(--sky) 6%, var(--paper));
  }
  body { margin: 0; overflow: hidden; background: var(--paper); color: var(--ink); }
  .yaa {
    position: absolute;
    width: 64px;
    height: 64px;
    background: url("${wave}") 0 0 / 1000% 200% no-repeat;
    color: var(--ink);
  }
  .dmg { position: absolute; inset: 0; background: var(--canvas); color: var(--ink); }
  .dmg::before {
    content: "";
    position: absolute;
    inset: 0;
    background: radial-gradient(circle, var(--grid) .7px, transparent 1.2px) 0 0 / 7px 7px;
    color: var(--ink);
    mask-image: radial-gradient(ellipse 70% 62% at ${midpoint}px ${appPosition.y}px,
      transparent 42%, currentColor);
  }
  .direction {
    position: absolute;
    left: ${midpoint}px;
    top: ${appPosition.y}px;
    transform: translate(-50%, -50%);
    width: 116px;
    height: 60px;
  }
  .direction .yaa { bottom: 24px; left: 20px; }
  .sidebar {
    width: 164px;
    height: 100vh;
    display: grid;
    place-items: center;
    background: var(--canvas);
    color: var(--ink);
  }
  .sidebar::before {
    content: "";
    width: 120px;
    height: 120px;
    border-radius: 22.5%;
    background: var(--sky) url("${face}") center / cover no-repeat;
    color: var(--ink);
  }
  .header .yaa { width: 54px; height: 54px; top: 2px; right: 12px; }
  @media (width: 150px) { .header .yaa { right: 48px; } }
</style>`;

// Extend the arrow's shaft into a perch, clear of both 128pt Finder icons.
// The arrow fills the 60px height; its shaft is 4.172 units thick on the icon grid.
const arrowScale = 60 / ICON_GRID;
const dmg = `<div class="dmg"><div class="direction">
  <div class="yaa"></div>
  <svg width="116" height="60" viewBox="0 0 116 60">
    <path d="M6 30H72" stroke="currentColor" stroke-width="${(4.172 * arrowScale).toFixed(2)}" stroke-linecap="round"/>
    <g transform="translate(60 0) scale(${arrowScale})">${ICONS.right}</g>
  </svg>
</div></div>`;
const sidebar = '<div class="sidebar"></div>';
const header = '<div class="header"><div class="yaa"></div></div>';
const pages = [
  ["dmg-background", windowSize.width, windowSize.height, dmg],
  ["nsis-sidebar", 164, 314, sidebar],
  ["nsis-header", 150, 57, header],
  ["wix-dialog", 493, 312, sidebar],
  ["wix-banner", 493, 58, header],
];

const browser = await chromium.launch();
try {
  const tab = await browser.newPage({ deviceScaleFactor: 2 });
  for (const [name, width, height, body] of pages) {
    await tab.setViewportSize({ width, height });
    await tab.setContent(`<!doctype html>${style}${body}`, { waitUntil: "load" });
    await tab.screenshot({ path: fileURLToPath(new URL(`./${name}.png`, import.meta.url)) });
  }
} finally {
  await browser.close();
}
