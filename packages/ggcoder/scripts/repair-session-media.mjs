#!/usr/bin/env node
// repair-session-media: relink session images that re-archiving turned into
// 61-byte junk assets (each re-archive stored the previous asset reference as
// if it were image bytes). A junk asset is that reference decoded as base64, so
// re-encoding it gives back all but the last bits of the previous asset's hash;
// the chain ends at the original image, still in the same .assets folder.
//
//   node packages/ggcoder/scripts/repair-session-media.mjs                 # dry run, ~/.gg
//   node packages/ggcoder/scripts/repair-session-media.mjs --gg-dir <dir>  # another copy
//   node packages/ggcoder/scripts/repair-session-media.mjs --apply [--backup-dir <dir>]
//
// Dry run writes nothing. --apply rewrites only session files with a junk
// reference whose chain ends at a real image: each is backed up first, written
// to a temp file and renamed over the original (mtime kept), and skipped if it
// changed while being repaired or was modified in the last 10 minutes
// (a live session; --include-recent overrides). Junk assets are left in place.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
function opt(name, fallback) {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : fallback;
}

const GG_DIR = path.resolve(opt("gg-dir", path.join(os.homedir(), ".gg")));
const APPLY = flag("apply");
const RECENT_MS = flag("include-recent") ? 0 : 10 * 60_000;
const BACKUP_DIR = path.resolve(
  opt(
    "backup-dir",
    path.join(GG_DIR, "media-repair-backup", new Date().toISOString().replace(/[:.]/g, "-")),
  ),
);
const STORES = [
  "sessions",
  "chat-sessions",
  "motion-sessions",
  "subagent-sessions",
  "friend-sessions",
];
const MARKER = /gg-session-asset:v1:([0-9a-f]{64})/g;
const JUNK_SIZE = 61;
const JUNK = /^gg\+session\+assetv1([0-9a-f]{63})/;

/** Session content files (plain or gzip), not redirect stubs or asset folders. */
function* sessionFiles(dir) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (!e.name.endsWith(".assets")) yield* sessionFiles(full);
    } else if (e.isFile() && /\.jsonl(\.gz)?$/.test(e.name)) {
      yield full;
    }
  }
}

function readContent(file) {
  const raw = fs.readFileSync(file);
  const gzip = raw[0] === 0x1f && raw[1] === 0x8b;
  const text = gzip ? zlib.gunzipSync(raw).toString("utf8") : raw.toString("utf8");
  return { text, gzip };
}

/** The original asset a reference leads to: itself when healthy, null when the chain breaks. */
function resolveChain(assetsDir, names, sha) {
  let current = sha;
  for (let hops = 0; hops < 64; hops++) {
    let bytes;
    try {
      bytes = fs.readFileSync(path.join(assetsDir, current));
    } catch {
      return { sha: null, hops, missing: hops === 0 };
    }
    const junk = bytes.length === JUNK_SIZE ? JUNK.exec(bytes.toString("base64")) : null;
    if (!junk) return { sha: current, hops };
    const next = names.filter((n) => n.startsWith(junk[1]));
    if (next.length !== 1) return { sha: null, hops };
    current = next[0];
  }
  return { sha: null, hops: 64 };
}

function writeAtomic(file, data, mtime) {
  const temp = `${file}.repair-${process.pid}.tmp`;
  fs.writeFileSync(temp, data, { flag: "wx" });
  const fd = fs.openSync(temp, "r");
  fs.fsyncSync(fd);
  fs.closeSync(fd);
  fs.renameSync(temp, file);
  fs.utimesSync(file, mtime, mtime);
}

const report = { ggDir: GG_DIR, apply: APPLY, files: [], totals: {} };
const totals = {
  missingAssets: 0,
  filesScanned: 0,
  filesAffected: 0,
  references: 0,
  junkReferences: 0,
  repairable: 0,
  unrecoverable: 0,
  repaired: 0,
  skippedFiles: 0,
};

for (const store of STORES) {
  for (const file of sessionFiles(path.join(GG_DIR, store))) {
    const plain = file.endsWith(".gz") ? file.slice(0, -3) : file;
    const assetsDir = `${plain}.assets`;
    if (!fs.existsSync(assetsDir)) continue;
    let content;
    try {
      content = readContent(file);
    } catch {
      continue;
    }
    if (content.text.startsWith('{"type":"gg_session_redirect"')) continue;
    totals.filesScanned++;
    const shas = [...new Set([...content.text.matchAll(MARKER)].map((m) => m[1]))];
    if (shas.length === 0) continue;
    const names = fs.readdirSync(assetsDir);
    const mapping = new Map();
    let junk = 0;
    let unrecoverable = 0;
    let missing = 0;
    let maxHops = 0;
    for (const sha of shas) {
      const { sha: original, hops, missing: gone } = resolveChain(assetsDir, names, sha);
      // Never stored (or since removed): not junk, nothing to relink.
      if (gone) {
        missing++;
        continue;
      }
      if (hops === 0 && original === sha) continue;
      junk++;
      maxHops = Math.max(maxHops, hops);
      if (original && original !== sha) mapping.set(sha, original);
      else unrecoverable++;
    }
    totals.references += shas.length;
    totals.missingAssets += missing;
    if (junk === 0) continue;
    totals.filesAffected++;
    totals.junkReferences += junk;
    totals.repairable += mapping.size;
    totals.unrecoverable += unrecoverable;
    const entry = {
      file: path.relative(GG_DIR, file),
      references: shas.length,
      junk,
      repairable: mapping.size,
      unrecoverable,
      maxLayers: maxHops,
      status: "dry-run",
    };
    report.files.push(entry);
    if (!APPLY || mapping.size === 0) continue;

    const before = fs.statSync(file);
    if (RECENT_MS && Date.now() - before.mtimeMs < RECENT_MS) {
      entry.status = "skipped: modified in the last 10 minutes";
      totals.skippedFiles++;
      continue;
    }
    const fixed = content.text.replace(MARKER, (whole, sha) =>
      mapping.has(sha) ? `gg-session-asset:v1:${mapping.get(sha)}` : whole,
    );
    const backup = path.join(BACKUP_DIR, path.relative(GG_DIR, file));
    fs.mkdirSync(path.dirname(backup), { recursive: true });
    fs.copyFileSync(file, backup, fs.constants.COPYFILE_EXCL);
    fs.utimesSync(backup, before.mtime, before.mtime);
    const data = content.gzip ? zlib.gzipSync(fixed) : Buffer.from(fixed, "utf8");
    const now = fs.statSync(file);
    if (now.size !== before.size || now.mtimeMs !== before.mtimeMs) {
      entry.status = "skipped: changed while repairing";
      totals.skippedFiles++;
      continue;
    }
    writeAtomic(file, data, before.mtime);
    entry.status = "repaired";
    entry.backup = path.relative(GG_DIR, backup);
    totals.repaired += mapping.size;
  }
}

report.totals = totals;
for (const f of report.files)
  console.log(
    `${f.status.padEnd(9)} refs=${String(f.references).padStart(4)} junk=${String(f.junk).padStart(4)} repairable=${String(f.repairable).padStart(4)} lost=${String(f.unrecoverable).padStart(3)} layers=${String(f.maxLayers).padStart(2)}  ${f.file}`,
  );
console.log(JSON.stringify(totals));
if (APPLY) {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  fs.writeFileSync(path.join(BACKUP_DIR, "report.json"), JSON.stringify(report, null, 2));
  console.log(`backups and report: ${BACKUP_DIR}`);
}
