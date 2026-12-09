import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import type { PlayCritter, PlayTint } from "@kenkaiiii/gg-protocol";

/**
 * Play's shared pieces: its folder (`~/.gg/play`), where coders' sessions are
 * stored, one write queue per Play file, faces for captains, and the folder
 * rules for a channel's projects. Channels themselves are in play-channels.ts.
 */

export const PLAY_TINTS: readonly PlayTint[] = [
  "sky",
  "butter",
  "sage",
  "sand",
  "lilac",
  "mint",
  "peri",
  "rose",
  "steel",
  "olive",
];
const BODIES = ["wide", "round", "tall", "diamond", "gem"] as const;
const EARS = ["cat", "round", "horn", "antenna", "none"] as const;
const EYES = ["normal", "close", "big", "wide"] as const;

export const critterSchema = z.object({
  body: z.enum(BODIES),
  ears: z.enum(EARS),
  eyes: z.enum(EYES),
  tint: z.enum(["grey", ...PLAY_TINTS] as [PlayTint, ...PlayTint[]]),
}) satisfies z.ZodType<PlayCritter>;

export type PlayResult<T> = { ok: true; value: T } | { ok: false; error: string };

/** Folder holding the channels file and every channel's folder. */
export function playRoot(agentDir: string): string {
  return path.join(agentDir, "play");
}

/** Where coders' sessions are stored, away from Code's project lists. */
export function playSessionsDir(agentDir: string): string {
  return path.join(playRoot(agentDir), "sessions");
}

/** A resolved, existing project folder from an absolute path. */
export async function resolveProjectDir(project: string): Promise<PlayResult<string>> {
  if (!path.isAbsolute(project)) return { ok: false, error: `Not an absolute path: ${project}` };
  const dir = path.resolve(project);
  const stat = await fs.stat(dir).catch(() => null);
  if (!stat?.isDirectory()) return { ok: false, error: `Not a folder: ${dir}` };
  return { ok: true, value: dir };
}

// Read, change, write back: one queue per Play file so two changes never drop each other.
const playWrites = new Map<string, Promise<unknown>>();

/** Run `change` after every earlier change queued under `file`. */
export function withPlayLock<T>(file: string, change: () => Promise<T>): Promise<T> {
  const next = (playWrites.get(file) ?? Promise.resolve()).catch(() => {}).then(change);
  playWrites.set(file, next);
  void next
    .catch(() => {})
    .finally(() => {
      if (playWrites.get(file) === next) playWrites.delete(file);
    });
  return next;
}

/** A file-safe id from a name. */
export function playSlug(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 32) || "channel"
  );
}

/** A stable 32-bit hash of `text` (FNV-1a). */
export function playHash(text: string): number {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

function faceKey(c: PlayCritter): string {
  return `${c.body}/${c.ears}/${c.eyes}/${c.tint}`;
}

/** A face from `name`, with the first tint nobody has, and never one of `used`. */
export function pickCritter(name: string, used: readonly PlayCritter[]): PlayCritter {
  const taken = new Set(used.map(faceKey));
  const tints = new Set(used.map((c) => c.tint));
  const base = name.toLowerCase();
  let fallback: PlayCritter | null = null;
  for (let salt = 0; salt < 64; salt++) {
    const h = playHash(salt === 0 ? base : `${base}#${salt}`);
    const critter: PlayCritter = {
      body: BODIES[h % BODIES.length] ?? "round",
      ears: EARS[(h >>> 4) % EARS.length] ?? "none",
      eyes: EYES[(h >>> 8) % EYES.length] ?? "normal",
      tint:
        PLAY_TINTS.find((t) => !tints.has(t)) ??
        PLAY_TINTS[(h >>> 12) % PLAY_TINTS.length] ??
        "sky",
    };
    fallback ??= critter;
    if (!taken.has(faceKey(critter))) return critter;
  }
  return fallback ?? { body: "round", ears: "none", eyes: "normal", tint: "sky" };
}

/** True when `inner` is `outer` or inside it. */
export function folderInside(outer: string, inner: string): boolean {
  const rel = path.relative(path.resolve(outer), path.resolve(inner));
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/**
 * openbot's folder rules: an existing folder, not one that already holds Play's
 * own data, not one already covered by a folder on the list, within the limit.
 * A folder that contains listed ones replaces them. Returns the new list.
 */
export async function withFolderAdded(
  folders: readonly string[],
  raw: string,
  limit: number,
  playDir: string,
): Promise<PlayResult<string[]>> {
  const dir = await resolveProjectDir(raw);
  if (!dir.ok) return dir;
  if (folderInside(playDir, dir.value) || folderInside(dir.value, playDir)) {
    return { ok: false, error: `You can't add ${dir.value}: it holds Play's own data` };
  }
  const covering = folders.find((f) => folderInside(f, dir.value));
  if (covering) {
    return {
      ok: false,
      error:
        path.resolve(covering) === dir.value
          ? `${dir.value} is already added`
          : `${dir.value} is in ${covering}, which is already added`,
    };
  }
  const kept = folders.filter((f) => !folderInside(dir.value, f));
  if (kept.length >= limit) return { ok: false, error: `You can add at most ${limit} folders` };
  return { ok: true, value: [...kept, dir.value] };
}
