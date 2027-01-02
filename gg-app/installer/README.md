# Installer artwork

The macOS disk image and both Windows wizards render the workspace’s default
wallpaper from `appearance.ts` with the real `App.css` and `Studio.css` layers.
Finder uses the light scene for its labels; Windows uses the dark scene only
in the artwork regions. Yaa’s wave comes from `src/assets/yaa.webp` and the
blue Softie face from `icon-art.png`. The PNGs are 2× source renders. Tauri
ships the checked-in files under `out/`, so regenerate and check in both sets
after a wallpaper or artwork change.

From the repo root, with Playwright Chromium available (the first two commands
are only needed when Yaa or the app icon changes):

```sh
node_modules/.bin/tsx gg-app/scripts/build-yaa.mjs
node gg-app/scripts/build-icons.mjs # macOS also builds icon.icns
node_modules/.bin/tsx gg-app/installer/build-pages.mjs
pnpm --filter gg-app installer:art
pnpm --filter gg-app test installer-art
```

- Finder: `dmg-background.png` is tagged at 144 DPI for a 660×400pt window.
  Yaa stands on the arrow between the icon positions in `tauri.conf.json`.
  Finder draws both 128pt icons and their labels on the light background.
- NSIS: `nsis-sidebar.bmp` (164×314) and `nsis-header.bmp` (150×57) fill the
  installer’s separate artwork regions.
- WiX: `wix-dialog.bmp` (493×312) and `wix-banner.bmp` (493×58) span the whole
  dialog. Keep the white regions empty for the wizard's localised text.

Both Windows formats use bottom-up 24-bit uncompressed BMP. `logo.png` is
separate: `scripts/build-icons.mjs` copies it from the 256px desktop icon.
