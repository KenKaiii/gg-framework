import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));

/**
 * Motion mode's private bundle: `<root>/plugin.json`, `<root>/skills/<name>/`
 * and `<root>/bin/hyperframes.mjs`. Deliberately NOT part of
 * `BUNDLED_SKILLS_DIRS` — Motion skills must never reach coder or chat.
 */
export const MOTION_BUNDLE_DIRS: readonly string[] = [
  path.resolve(MODULE_DIR, "motion"),
  path.resolve(MODULE_DIR, "../../assets/motion"),
];

/** Where Motion mode's skills and HyperFrames launcher live on disk. */
export interface MotionBundle {
  root: string;
  skillsDir: string;
  launcher: string;
  version: string;
}

/**
 * Locate Motion mode's bundle, or null when this install has none. Validates
 * the manifest so a half-copied bundle reads as absent, not as a broken mode.
 */
export async function findMotionBundle(
  candidates: readonly string[] = MOTION_BUNDLE_DIRS,
): Promise<MotionBundle | null> {
  for (const root of candidates) {
    try {
      const manifest = JSON.parse(await fs.readFile(path.join(root, "plugin.json"), "utf-8")) as {
        name?: unknown;
        version?: unknown;
      };
      if (manifest.name !== "hyperframes" || typeof manifest.version !== "string") continue;
      const launcher = path.join(root, "bin", "hyperframes.mjs");
      await fs.access(launcher);
      return { root, skillsDir: path.join(root, "skills"), launcher, version: manifest.version };
    } catch {
      // Missing or unreadable candidate — try the next layout.
    }
  }
  return null;
}
