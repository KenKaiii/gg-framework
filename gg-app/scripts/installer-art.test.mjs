import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const configUrl = new URL("../src-tauri/tauri.conf.json", import.meta.url);
const { macOS, windows } = JSON.parse(readFileSync(configUrl, "utf8")).bundle;

describe("bundled installer artwork", () => {
  it("loads the default wallpaper in the installer’s Node process without Vite", () => {
    const appearance = new URL("../src/appearance.ts", import.meta.url);
    const script = `import { DEFAULT_LOOK, wallpaperImage } from ${JSON.stringify(appearance.href)};
      process.stdout.write(wallpaperImage(DEFAULT_LOOK.wallpaper));`;
    const wallpaper = execFileSync(
      process.execPath,
      ["--import", "tsx", "--input-type=module", "-e", script],
      {
        cwd: new URL("../../packages/gg-engine/", import.meta.url),
        encoding: "utf8",
      },
    );
    expect(wallpaper).toBe("var(--onyx)");
  });

  it("preserves Finder's 2× artwork and 144 DPI placement", () => {
    const { background, windowSize } = macOS.dmg;
    const png = readFileSync(new URL(background, configUrl));
    expect(png.readUInt32BE(16)).toBe(windowSize.width * 2);
    expect(png.readUInt32BE(20)).toBe(windowSize.height * 2);
    const density = png.indexOf("pHYs");
    expect(density).toBeGreaterThan(0);
    expect(png.readUInt32BE(density + 4)).toBe(Math.round(144 / 0.0254));
    expect(png.readUInt32BE(density + 8)).toBe(Math.round(144 / 0.0254));
    expect(png[density + 12]).toBe(1);
  });

  it.each([
    [windows.nsis.sidebarImage, 164, 314],
    [windows.nsis.headerImage, 150, 57],
    [windows.wix.dialogImagePath, 493, 312],
    [windows.wix.bannerPath, 493, 58],
  ])("ships %s as a native 24-bit bitmap", (path, width, height) => {
    const bmp = readFileSync(new URL(path, configUrl));
    expect(bmp.toString("ascii", 0, 2)).toBe("BM");
    expect(bmp.readInt32LE(18)).toBe(width);
    expect(bmp.readInt32LE(22)).toBe(height);
    expect(bmp.readUInt16LE(28)).toBe(24);
    expect(bmp.readUInt32LE(30)).toBe(0);
    expect(bmp.length).toBe(54 + Math.ceil((width * 3) / 4) * 4 * height);
  });
});

it.each([
  [windows.wix.dialogImagePath, 164, 493],
  [windows.wix.bannerPath, 0, 420],
])("leaves room for the native WiX text in %s", (path, start, end) => {
  const bitmap = readFileSync(new URL(path, configUrl));
  const stride = Math.ceil((bitmap.readInt32LE(18) * 3) / 4) * 4;
  const white = Buffer.alloc((end - start) * 3, 255);
  for (let offset = bitmap.readUInt32LE(10); offset < bitmap.length; offset += stride) {
    expect(bitmap.subarray(offset + start * 3, offset + end * 3).equals(white)).toBe(true);
  }
});
