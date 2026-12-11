#!/usr/bin/env node
// Regenerates src/solar-icons.ts from the pinned @iconify-json/solar package.
// Usage: node scripts/gen-solar-icons.mjs [path/to/icons.json]
// Without a path it fetches the tarball with `npm pack` into a temp dir (nothing is installed).
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const VERSION = "1.2.18";

/** Our key → Solar id (Linear weight unless the id says otherwise). Existing keys first, in order. */
const ICONS = {
  attach: "paperclip-linear",
  branch: "git-branch-linear",
  tasks: "programming-linear",
  more: "menu-dots-linear",
  send: "arrow-up-linear",
  stop: "stop-bold",
  close: "close-linear",
  file: "file-text-linear",
  video: "videocamera-linear",
  cursor: "cursor-linear",
  search: "magnifier-linear",
  star: "star-linear",
  "star-filled": "star-bold",
  server: "server-2-linear",
  // Rail modes and the new key.
  plus: "add-square-linear",
  term: "code-square-linear",
  comment: "chat-round-line-linear",
  room: "gamepad-linear",
  goal: "target-linear",
  frame: "clapperboard-play-linear",
  gear: "settings-linear",
  // Everything else that was a pixel icon.
  add: "add-linear",
  find: "magnifier-linear",
  side: "sidebar-minimalistic-linear",
  panel: "siderbar-linear",
  dots: "menu-dots-linear",
  chev: "alt-arrow-down-linear",
  chevr: "alt-arrow-right-linear",
  back: "alt-arrow-left-linear",
  right: "arrow-right-linear",
  down: "arrow-down-linear",
  clip: "paperclip-linear",
  prompt: "command-linear",
  trophy: "cup-star-linear",
  play: "play-linear",
  pause: "pause-linear",
  next: "skip-next-linear",
  prev: "skip-previous-linear",
  sound: "volume-loud-linear",
  mute: "volume-cross-linear",
  minus: "minus-linear",
  check: "check-linear",
  cross: "close-circle-linear",
  reload: "restart-linear",
  monitor: "monitor-linear",
  tablet: "tablet-linear",
  phone: "smartphone-linear",
  globe: "global-linear",
  cog: "settings-linear",
  plane: "plain-linear",
  key: "key-linear",
  puzzle: "widget-add-linear",
  bolt: "bolt-linear",
  info: "info-circle-linear",
  warn: "danger-triangle-linear",
  error: "danger-circle-linear",
  history: "history-linear",
  list: "list-linear",
  trash: "trash-bin-minimalistic-linear",
  film: "video-frame-linear",
  at: "mention-circle-linear",
  folder: "folder-linear",
  eye: "eye-linear",
  hide: "eye-closed-linear",
  pen: "pen-linear",
  pin: "pin-linear",
  unpin: "pin-off-linear",
  window: "window-frame-linear",
  copy: "copy-linear",
  archive: "archive-linear",
  download: "download-minimalistic-linear",
  enter: "square-forward-linear",
  // Home's suggestion cards.
  shield: "shield-check-linear",
  diff: "code-file-linear",
  issue: "bug-linear",
  // The live preview's Ask GG Coder pill.
  "chat-dots": "chat-round-dots-linear",
  // The message box's `$` skills picker and skill chips.
  skill: "magic-stick-3-linear",
  // The preview's Disconnect key (an × would read as closing the panel).
  unlink: "link-broken-minimalistic-linear",
};

function loadIcons(path) {
  if (path) return JSON.parse(readFileSync(path, "utf8"));
  const dir = mkdtempSync(join(tmpdir(), "solar-icons-"));
  try {
    execFileSync("npm", ["pack", `@iconify-json/solar@${VERSION}`, "--silent"], {
      cwd: dir,
      stdio: ["ignore", "ignore", "inherit"],
      shell: process.platform === "win32",
    });
    execFileSync("tar", ["xzf", `iconify-json-solar-${VERSION}.tgz`], { cwd: dir });
    return JSON.parse(readFileSync(join(dir, "package", "icons.json"), "utf8"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Pure: an id's 24×24 body, following aliases; throws on anything missing or off-grid. */
export function solarBody(set, id) {
  let cur = id;
  for (let hops = 0; hops < 8; hops++) {
    const icon = set.icons[cur];
    if (icon) {
      const w = icon.width ?? set.width ?? 16;
      const h = icon.height ?? set.height ?? 16;
      if (w !== 24 || h !== 24 || icon.left || icon.top || icon.rotate || icon.hFlip || icon.vFlip)
        throw new Error(`${id} is not a plain 24×24 icon`);
      return icon.body;
    }
    const alias = set.aliases?.[cur];
    if (!alias) break;
    if (Object.keys(alias).some((k) => k !== "parent"))
      throw new Error(`${id} is a transformed alias`);
    cur = alias.parent;
  }
  throw new Error(`@iconify-json/solar@${VERSION} has no icon "${id}"`);
}

async function main() {
  const set = loadIcons(process.argv[2]);
  const missing = [];
  const lines = [];
  for (const [key, id] of Object.entries(ICONS)) {
    try {
      lines.push(`  ${JSON.stringify(key)}: ${JSON.stringify(solarBody(set, id))},`);
    } catch (e) {
      missing.push(e.message);
    }
  }
  if (missing.length) {
    console.error(missing.join("\n"));
    process.exit(1);
  }
  const src = [
    `// Generated by scripts/gen-solar-icons.mjs from @iconify-json/solar ${VERSION}: Solar Icons by 480 Design, CC BY 4.0 (see NOTICE).`,
    "// 24×24 bodies; the Linear weight, as Zeron's UI uses. Edit the table in the script, not this file.",
    "export const SOLAR_ICONS = {",
    ...lines,
    "} as const;",
    "",
    "export type SolarIconName = keyof typeof SOLAR_ICONS;",
    "",
  ].join("\n");
  const out = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "solar-icons.ts");
  const prettier = await import("prettier");
  const options = (await prettier.resolveConfig(out)) ?? {};
  writeFileSync(out, await prettier.format(src, { ...options, filepath: out }));
  console.log(`wrote ${Object.keys(ICONS).length} icons to ${out}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
