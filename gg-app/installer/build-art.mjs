// NSIS and WiX both need uncompressed, bottom-up 24-bit BMP files.
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { studioPalette } from "./studio-art.mjs";

const require = createRequire(
  join(
    dirname(fileURLToPath(import.meta.url)),
    "..",
    "..",
    "packages",
    "gg-engine",
    "package.json",
  ),
);
const sharp = require("sharp");

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, "out");

/** Pack RGB pixels (row-major, top-down) into a 24-bit uncompressed BMP. */
function encodeBmp(rgb, width, height) {
  const rowSize = Math.ceil((width * 3) / 4) * 4; // 4-byte aligned
  const pixelArraySize = rowSize * height;
  const fileSize = 54 + pixelArraySize;
  const buf = Buffer.alloc(fileSize);

  // BITMAPFILEHEADER (14 bytes)
  buf.write("BM", 0, "ascii");
  buf.writeUInt32LE(fileSize, 2);
  buf.writeUInt32LE(54, 10); // pixel data offset
  // BITMAPINFOHEADER (40 bytes)
  buf.writeUInt32LE(40, 14);
  buf.writeInt32LE(width, 18);
  buf.writeInt32LE(height, 22); // positive → bottom-up
  buf.writeUInt16LE(1, 26); // planes
  buf.writeUInt16LE(24, 28); // bpp
  buf.writeUInt32LE(pixelArraySize, 34);

  // Pixel array: bottom-up rows, BGR order.
  for (let y = 0; y < height; y++) {
    const srcRow = (height - 1 - y) * width * 3;
    let dst = 54 + y * rowSize;
    for (let x = 0; x < width; x++) {
      const s = srcRow + x * 3;
      buf[dst++] = rgb[s + 2]; // B
      buf[dst++] = rgb[s + 1]; // G
      buf[dst++] = rgb[s]; // R
    }
  }
  return buf;
}

async function toBmp(name, width, height, artWidth = width) {
  const outName = `${name}.bmp`;
  const art = sharp(join(here, `${name}.png`))
    .extract({ left: 0, top: 0, width: artWidth * 2, height: height * 2 })
    .resize(artWidth, height);
  // Add the native text margin after resizing so the wallpaper doesn't bleed into the white.
  if (artWidth < width) {
    art.extend({ right: width - artWidth, background: studioPalette().light["surface-3"] });
  }
  const rgb = await art.removeAlpha().raw().toBuffer();
  const bmp = encodeBmp(rgb, width, height);
  writeFileSync(join(outDir, outName), bmp);
  console.log(`wrote ${outName} (${width}×${height}, ${bmp.length} bytes)`);
}

async function main() {
  mkdirSync(outDir, { recursive: true });

  // Finder uses the PNG density to display 1320×800 pixels at 660×400 points.
  await sharp(join(here, "dmg-background.png"))
    .withMetadata({ density: 144 })
    .png()
    .toFile(join(outDir, "dmg-background.png"));
  console.log("wrote dmg-background.png (1320×800 @144dpi → 660×400pt retina)");

  await toBmp("nsis-sidebar", 164, 314);
  await toBmp("nsis-header", 150, 57);
  await toBmp("wix-dialog", 493, 312, 164);
  await toBmp("wix-banner", 493, 58);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
