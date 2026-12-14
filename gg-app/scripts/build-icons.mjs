// Builds GG Coder's whole icon set from one piece of art: icon-art.png, a
// full-bleed 1024px square (Yaa’s eyes and red cheeks on blue).
//
//   node gg-app/scripts/build-icons.mjs
//
// Writes, under gg-app/:
//   src-tauri/icons/*.png, icon.icns, icon.ico   desktop app + Windows tiles
//   src-tauri/icons/tray-mac.png                 macOS menu-bar template (Yaa silhouette, black on clear)
//   src-tauri/icons/ios/*, android/*             mobile sets
//   installer/logo.png                           NSIS installer art (copy of 256px)
//   public/favicon.png                           browser-tab icon for index.html
//   icon-source.png                              the 1024px macOS-style master
//
// The .icns step uses macOS `iconutil`; elsewhere it is skipped with a note.
// Rasterising uses sharp, resolved from packages/gg-engine like installer/build-art.mjs.
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, "..");
const require = createRequire(join(app, "..", "packages", "gg-engine", "package.json"));
const sharp = require("sharp");

const ART = readFileSync(join(app, "icon-art.png"));
export const BG = "#59a6f9"; // the art's background, for opaque and adaptive fills

/** Continuous-corner rounded square ("squircle") at x,y with side s. */
function squircle(x, y, s) {
  const r = s * 0.225;
  const k = r * 0.45;
  return (
    `M${x + r},${y} H${x + s - r} C${x + s - k},${y} ${x + s},${y + k} ${x + s},${y + r} ` +
    `V${y + s - r} C${x + s},${y + s - k} ${x + s - k},${y + s} ${x + s - r},${y + s} ` +
    `H${x + r} C${x + k},${y + s} ${x},${y + s - k} ${x},${y + s - r} ` +
    `V${y + r} C${x},${y + k} ${x + k},${y} ${x + r},${y} Z`
  );
}

/**
 * The macOS menu-bar template: Yaa's tile as a black silhouette with the eyes
 * and cheeks cut out. Every pixel far from the face blue becomes a hole.
 */
async function trayPng(size, inset = 0.9) {
  const { data, info } = await sharp(ART).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const [br, bg, bb] = [1, 3, 5].map((i) => parseInt(BG.slice(i, i + 2), 16));
  const n = info.width * info.height;
  const out = Buffer.alloc(n * 4); // black RGB; only alpha varies
  for (let i = 0; i < n; i++) {
    const d = Math.hypot(data[i * 3] - br, data[i * 3 + 1] - bg, data[i * 3 + 2] - bb);
    out[i * 4 + 3] = Math.round(255 * Math.min(1, Math.max(0, (120 - d) / 80)));
  }
  const s = info.width;
  const t = Math.round(size * inset);
  const o = Math.round((size - t) / 2);
  const glyph = await sharp(out, { raw: { width: s, height: s, channels: 4 } })
    .composite([
      {
        input: Buffer.from(
          `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}"><path d="${squircle(0, 0, s)}"/></svg>`,
        ),
        blend: "dest-in",
      },
    ])
    .png()
    .toBuffer();
  const small = await sharp(glyph).resize(t, t, { kernel: "lanczos3" }).png().toBuffer();
  return sharp({
    create: { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite([{ input: small, left: o, top: o }])
    .png();
}

/**
 * The art clipped to a tile on a clear canvas.
 * - shape: "squircle" | "square" | "circle"
 * - inset: tile size as a fraction of the canvas (macOS grid: 824/1024)
 */
async function tile(size, { shape = "squircle", inset = 824 / 1024 }) {
  const t = Math.round(size * inset);
  const o = Math.round((size - t) / 2);
  const mask =
    shape === "circle"
      ? `<circle cx="${t / 2}" cy="${t / 2}" r="${t / 2}"/>`
      : shape === "square"
        ? `<rect width="${t}" height="${t}"/>`
        : `<path d="${squircle(0, 0, t)}"/>`;
  const art = await sharp(ART)
    .resize(t, t, { kernel: "lanczos3" })
    .ensureAlpha()
    .composite([
      {
        input: Buffer.from(
          `<svg xmlns="http://www.w3.org/2000/svg" width="${t}" height="${t}">${mask}</svg>`,
        ),
        blend: "dest-in",
      },
    ])
    .png()
    .toBuffer();
  return sharp({
    create: { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite([{ input: art, left: o, top: o }])
    .png();
}

// Variants per destination.
const MAC = { shape: "squircle", inset: 824 / 1024 }; // macOS grid, padded
const SMALL = { shape: "squircle", inset: 0.94 }; // ≤ 48px: fill the space
const WIN = { shape: "squircle", inset: 0.92 }; // Windows tiles / .ico
const IOS = { shape: "square", inset: 1 }; // opaque, iOS rounds it itself
const ANDROID = { shape: "squircle", inset: 0.9 };
const ANDROID_ROUND = { shape: "circle", inset: 0.9 };
const ANDROID_FG = { shape: "squircle", inset: 0.6 }; // inside the 66dp safe zone
const TRAY = { tray: true };

async function png(size, variant, { opaque = false } = {}) {
  let img = variant.tray ? await trayPng(size) : await tile(size, variant);
  if (opaque)
    img = sharp(await img.toBuffer())
      .flatten({ background: BG })
      .png();
  return img.toBuffer();
}

async function write(rel, size, variant, opts) {
  const file = join(app, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, await png(size, variant, opts));
  return file;
}

/** A .ico holding PNG images (Vista+ reads PNG entries directly). */
function ico(images) {
  const header = Buffer.alloc(6 + images.length * 16);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // icon
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ size, data }, i) => {
    const e = 6 + i * 16;
    header.writeUInt8(size >= 256 ? 0 : size, e);
    header.writeUInt8(size >= 256 ? 0 : size, e + 1);
    header.writeUInt16LE(1, e + 4); // planes
    header.writeUInt16LE(32, e + 6); // bpp
    header.writeUInt32LE(data.length, e + 8);
    header.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...images.map((i) => i.data)]);
}

async function main() {
  const icons = "src-tauri/icons";
  const small = (s) => (s <= 48 ? SMALL : MAC);

  // Desktop app icons (referenced by tauri.conf.json bundle.icon).
  for (const [name, size] of [
    ["32x32.png", 32],
    ["64x64.png", 64],
    ["128x128.png", 128],
    ["128x128@2x.png", 256],
    ["icon.png", 512],
  ]) {
    await write(`${icons}/${name}`, size, small(size));
  }

  // Windows Store tiles.
  for (const s of [30, 44, 71, 89, 107, 142, 150, 284, 310]) {
    await write(`${icons}/Square${s}x${s}Logo.png`, s, s <= 48 ? SMALL : WIN);
  }
  await write(`${icons}/StoreLogo.png`, 50, WIN);

  // macOS menu-bar template: black glyph on clear; macOS tints it.
  await write(`${icons}/tray-mac.png`, 72, TRAY);

  // Windows .ico.
  const icoSizes = [16, 24, 32, 48, 64, 256];
  const icoImages = [];
  for (const size of icoSizes)
    icoImages.push({ size, data: await png(size, size <= 48 ? SMALL : WIN) });
  writeFileSync(join(app, icons, "icon.ico"), ico(icoImages));

  // macOS .icns via iconutil.
  if (process.platform === "darwin") {
    const dir = mkdtempSync(join(tmpdir(), "gg-icon-"));
    const set = join(dir, "icon.iconset");
    mkdirSync(set);
    for (const [base, s] of [
      ["16x16", 16],
      ["32x32", 32],
      ["128x128", 128],
      ["256x256", 256],
      ["512x512", 512],
    ]) {
      writeFileSync(join(set, `icon_${base}.png`), await png(s, small(s)));
      writeFileSync(join(set, `icon_${base}@2x.png`), await png(s * 2, small(s * 2)));
    }
    execFileSync("iconutil", ["-c", "icns", set, "-o", join(app, icons, "icon.icns")]);
    rmSync(dir, { recursive: true, force: true });
  } else {
    console.warn("skipped icon.icns: iconutil is macOS-only");
  }

  // iOS (opaque, full-bleed: iOS applies its own mask).
  for (const [name, size] of [
    ["AppIcon-20x20@1x.png", 20],
    ["AppIcon-20x20@2x.png", 40],
    ["AppIcon-20x20@2x-1.png", 40],
    ["AppIcon-20x20@3x.png", 60],
    ["AppIcon-29x29@1x.png", 29],
    ["AppIcon-29x29@2x.png", 58],
    ["AppIcon-29x29@2x-1.png", 58],
    ["AppIcon-29x29@3x.png", 87],
    ["AppIcon-40x40@1x.png", 40],
    ["AppIcon-40x40@2x.png", 80],
    ["AppIcon-40x40@2x-1.png", 80],
    ["AppIcon-40x40@3x.png", 120],
    ["AppIcon-60x60@2x.png", 120],
    ["AppIcon-60x60@3x.png", 180],
    ["AppIcon-76x76@1x.png", 76],
    ["AppIcon-76x76@2x.png", 152],
    ["AppIcon-83.5x83.5@2x.png", 167],
    ["AppIcon-512@2x.png", 1024],
  ]) {
    await write(`${icons}/ios/${name}`, size, IOS, { opaque: true });
  }

  // Android launcher icons (legacy, round, adaptive foreground).
  for (const [density, size, fg] of [
    ["mdpi", 48, 108],
    ["hdpi", 49, 162],
    ["xhdpi", 96, 216],
    ["xxhdpi", 144, 324],
    ["xxxhdpi", 192, 432],
  ]) {
    await write(`${icons}/android/mipmap-${density}/ic_launcher.png`, size, ANDROID);
    await write(`${icons}/android/mipmap-${density}/ic_launcher_round.png`, size, ANDROID_ROUND);
    await write(`${icons}/android/mipmap-${density}/ic_launcher_foreground.png`, fg, ANDROID_FG);
  }
  writeFileSync(
    join(app, icons, "android/values/ic_launcher_background.xml"),
    `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n  <color name="ic_launcher_background">${BG}</color>\n</resources>`,
  );

  // Browser-tab icon for the webview page (index.html).
  await write("public/favicon.png", 64, small(64));

  // Installer art uses the 256px icon; the master lives next to the app.
  writeFileSync(join(app, "installer/logo.png"), readFileSync(join(app, icons, "128x128@2x.png")));
  await write("icon-source.png", 1024, MAC);

  console.log("icons written");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
