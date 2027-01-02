// Render the native installers at 2×. Finder and Windows supply all localised text.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { DEFAULT_LOOK, wallpaperImage } from "../src/appearance.ts";
import { ICON_GRID, ICONS } from "../src/icons.ts";
import { installerImages, studioPalette } from "./studio-art.mjs";

const config = JSON.parse(readFileSync(new URL("../src-tauri/tauri.conf.json", import.meta.url)));
const { windowSize, appPosition, applicationFolderPosition } = config.bundle.macOS.dmg;
const { dark, light } = studioPalette();
const { wave, face } = installerImages();
const midpoint = (appPosition.x + applicationFolderPosition.x) / 2;
const { wallpaper } = DEFAULT_LOOK;
const workspace = ["App.css", "Studio.css"]
  .map((file) => readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8"))
  .join("\n");

const style = `<style>
  ${workspace}
  :root {
    --wallpaper: ${wallpaperImage(wallpaper)};
    --paper: ${light["surface-3"]};
    --ink: ${dark.glass};
  }
  body { background: var(--paper); color: var(--ink); }
  .yaa {
    position: absolute;
    width: 76px;
    height: 76px;
    background: url("${wave}") 0 0 / 1000% 200% no-repeat;
    color: var(--ink);
  }
  .direction {
    position: absolute;
    left: ${midpoint}px;
    top: ${appPosition.y}px;
    transform: translate(-50%, -50%);
    width: 116px;
    height: 60px;
    color: var(--ink);
  }
  .direction .yaa { bottom: 23px; left: 14px; }
  .sidebar {
    width: 164px;
    align-items: center;
    justify-content: center;
  }
  .sidebar img { width: 120px; height: 120px; border-radius: 22.5%; }
  .header {
    position: absolute;
    top: 50%;
    right: 16px;
    transform: translateY(-50%);
    width: 46px;
    height: 46px;
    border-radius: var(--radius-button);
  }
  .header .yaa { inset: 1px; width: 44px; height: 44px; }
  @media (width: 150px) { .header { right: 52px; } }
</style>`;

// Extend the arrow's shaft into a perch, clear of both 128pt Finder icons.
// The arrow fills the 60px height; its shaft is 4.172 units thick on the icon grid.
const arrowScale = 60 / ICON_GRID;
const dmg = `<div class="app"><div class="direction">
  <div class="yaa"></div>
  <svg width="116" height="60" viewBox="0 0 116 60">
    <path d="M6 30H72" stroke="currentColor" stroke-width="${(4.172 * arrowScale).toFixed(2)}" stroke-linecap="round"/>
    <g transform="translate(60 0) scale(${arrowScale})">${ICONS.right}</g>
  </svg>
</div></div>`;
const sidebar = `<div class="app sidebar"><img src="${face}" alt=""></div>`;
const header = '<div class="app header"><div class="yaa"></div></div>';
const pages = [
  ["dmg-background", windowSize.width, windowSize.height, "light", dmg],
  ["nsis-sidebar", 164, 314, "dark", sidebar],
  ["nsis-header", 150, 57, "dark", header],
  ["wix-dialog", 493, 312, "dark", sidebar],
  ["wix-banner", 493, 58, "dark", header],
];

const browser = await chromium.launch();
try {
  const tab = await browser.newPage({ deviceScaleFactor: 2, reducedMotion: "reduce" });
  for (const [name, width, height, theme, body] of pages) {
    await tab.setViewportSize({ width, height });
    await tab.setContent(
      `<!doctype html><html data-wallpaper="${wallpaper}" data-theme="${theme}">${style}<body>${body}</body></html>`,
      { waitUntil: "load" },
    );
    const scene = await tab
      .locator(".app")
      .evaluate((el) => getComputedStyle(el, "::after").backgroundImage);
    if (!scene.includes("radial-gradient")) throw new Error(`Missing workspace scene for ${name}`);
    await tab.screenshot({ path: fileURLToPath(new URL(`./${name}.png`, import.meta.url)) });
  }
} finally {
  await browser.close();
}
