#!/usr/bin/env node
// Regenerates src/icons.ts from the pinned @iconify-json/f7 package (Framework7 Icons).
// Usage: node scripts/gen-icons.mjs [path/to/icons.json]
// Without a path it fetches the tarball with `npm pack` into a temp dir (nothing is installed).
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const VERSION = "1.2.2";
/** Every Framework7 icon is drawn on this square grid. */
export const GRID = 56;

/** Our key → Framework7 id (the outline weight unless the id ends in -fill). Existing keys first, in order. */
const ICONS = {
  attach: "paperclip",
  branch: "arrow-branch",
  tasks: "hourglass",
  more: "ellipsis",
  send: "arrow-up",
  stop: "stop-fill",
  close: "xmark",
  file: "doc-text",
  video: "videocam",
  cursor: "cursor-rays",
  search: "search",
  star: "star",
  "star-filled": "star-fill",
  server: "cube",
  // Rail modes and the new key.
  plus: "plus-square",
  term: "chevron-left-slash-chevron-right",
  comment: "chat-bubble",
  room: "gamecontroller",
  goal: "scope",
  frame: "film",
  gear: "gear-alt",
  // Everything else that was a pixel icon.
  add: "plus",
  find: "search",
  side: "sidebar-left",
  panel: "sidebar-right",
  dots: "ellipsis",
  chev: "chevron-down",
  chevr: "chevron-right",
  back: "chevron-left",
  right: "arrow-right",
  down: "arrow-down",
  clip: "paperclip",
  prompt: "command",
  play: "play",
  pause: "pause",
  next: "forward-end",
  prev: "backward-end",
  sound: "speaker-3",
  mute: "speaker-slash",
  minus: "minus",
  // The heavier tick: the thin one fades at status-mark sizes.
  check: "checkmark-alt",
  checked: "checkmark-circle",
  circle: "circle",
  cross: "xmark-circle",
  reload: "arrow-clockwise",
  monitor: "desktopcomputer",
  tablet: "device-tablet-portrait",
  phone: "device-phone-portrait",
  globe: "globe",
  cog: "gear-alt",
  plane: "paperplane",
  // Framework7 has no key glyph; a lock reads as "secret" in the same places.
  key: "lock",
  // MCP: extra tools for the agent.
  puzzle: "wrench",
  info: "info-circle",
  warn: "exclamationmark-triangle",
  error: "exclamationmark-circle",
  history: "clock",
  list: "list-bullet",
  trash: "trash",
  film: "film",
  at: "at",
  folder: "folder",
  eye: "eye",
  hide: "eye-slash",
  pen: "pencil",
  compose: "square-pencil",
  pin: "pin",
  unpin: "pin-slash",
  window: "macwindow",
  copy: "doc-on-doc",
  archive: "archivebox",
  download: "arrow-down-to-line",
  enter: "square-arrow-right",
  // Home's suggestion cards.
  shield: "checkmark-shield",
  diff: "plus-slash-minus",
  issue: "ant",
  // The live preview's Ask GG Coder pill.
  "chat-dots": "ellipses-bubble",
  // The message box's `$` skills picker and skill chips.
  skill: "wand-stars",
  // The preview's Disconnect key and "Remove from" a section (an × would read as closing the panel).
  unlink: "minus-circle",
  // The rail's What's new key.
  gift: "gift",
  photo: "photo",
  appearance: "circle-lefthalf-fill",
  restore: "arrow-counterclockwise",
};

function loadIcons(path) {
  if (path) return JSON.parse(readFileSync(path, "utf8"));
  const dir = mkdtempSync(join(tmpdir(), "f7-icons-"));
  try {
    execFileSync("npm", ["pack", `@iconify-json/f7@${VERSION}`, "--silent"], {
      cwd: dir,
      stdio: ["ignore", "ignore", "inherit"],
      shell: process.platform === "win32",
    });
    execFileSync("tar", ["xzf", `iconify-json-f7-${VERSION}.tgz`], { cwd: dir });
    return JSON.parse(readFileSync(join(dir, "package", "icons.json"), "utf8"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Pure: an id's body on the grid, following aliases; throws on anything missing or off-grid. */
export function iconBody(set, id) {
  let cur = id;
  for (let hops = 0; hops < 8; hops++) {
    const icon = set.icons[cur];
    if (icon) {
      const w = icon.width ?? set.width ?? 16;
      const h = icon.height ?? set.height ?? 16;
      if (
        w !== GRID ||
        h !== GRID ||
        icon.left ||
        icon.top ||
        icon.rotate ||
        icon.hFlip ||
        icon.vFlip
      )
        throw new Error(`${id} is not a plain ${GRID}×${GRID} icon`);
      return icon.body;
    }
    const alias = set.aliases?.[cur];
    if (!alias) break;
    if (Object.keys(alias).some((k) => k !== "parent"))
      throw new Error(`${id} is a transformed alias`);
    cur = alias.parent;
  }
  throw new Error(`@iconify-json/f7@${VERSION} has no icon "${id}"`);
}

async function main() {
  const set = loadIcons(process.argv[2]);
  const missing = [];
  const lines = [];
  for (const [key, id] of Object.entries(ICONS)) {
    try {
      lines.push(`  ${JSON.stringify(key)}: ${JSON.stringify(iconBody(set, id))},`);
    } catch (e) {
      missing.push(e.message);
    }
  }
  if (missing.length) {
    console.error(missing.join("\n"));
    process.exit(1);
  }
  const src = [
    `// Generated by scripts/gen-icons.mjs from @iconify-json/f7 ${VERSION}: Framework7 Icons by Vladimir Kharlampidi, MIT (see NOTICE).`,
    `// ${GRID}×${GRID} filled bodies. Edit the table in the script, not this file.`,
    `export const ICON_GRID = ${GRID};`,
    "",
    "export const ICONS = {",
    ...lines,
    "} as const;",
    "",
    "export type IconName = keyof typeof ICONS;",
    "",
  ].join("\n");
  const out = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "icons.ts");
  const prettier = await import("prettier");
  const options = (await prettier.resolveConfig(out)) ?? {};
  writeFileSync(out, await prettier.format(src, { ...options, filepath: out }));
  console.log(`wrote ${Object.keys(ICONS).length} icons to ${out}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
