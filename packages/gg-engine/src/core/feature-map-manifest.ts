// The project's feature list (`<project>/.gg-feature-map.json`): names, areas and starting files.
// Everything else on the map is measured. The file is shared through Git and written by the agent,
// often mid-way, so it's read leniently: bad entries are dropped, not the whole file.
import fs from "node:fs/promises";
import path from "node:path";

export const FEATURE_MAP_FILE = ".gg-feature-map.json";

export const MAX_FEATURES = 60;
export const MAX_FEATURE_FILES = 200;
export const MAX_HUBS = 8;
const MAX_FILE_BYTES = 512 * 1024;
const NAME_MAX = 40;
const AREA_MAX = 24;
const SAY_MAX = 200;

export interface ManifestFeature {
  readonly id: string;
  readonly name: string;
  readonly area: string;
  readonly say: string;
  /** Repo-relative POSIX paths; one ending in `/` lists every file under it. */
  readonly files: readonly string[];
  readonly links: readonly string[];
  /** Entry points named inside shared files (e.g. Tauri commands). */
  readonly commands: readonly string[];
  /** Log components (`[mcp]` in a log line) whose entries belong to this feature. */
  readonly logs: readonly string[];
}

export interface FeatureMapManifest {
  readonly features: readonly ManifestFeature[];
  /** Shared files most features pass through, in call order. */
  readonly hubs: readonly string[];
  /** Paths left off the map (mockups, vendored code); a `/` suffix covers a folder. */
  readonly ignore: readonly string[];
}

export type ManifestResult = { ok: true; value: FeatureMapManifest } | { ok: false; error: string };

const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

const text = (v: unknown, max: number): string =>
  typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";

/** A repo-relative POSIX path, or null for anything absolute, escaping or empty. */
export function cleanRepoPath(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  let p = raw.trim().replace(/\\/g, "/").replace(/^\.\//, "");
  if (!p || p.startsWith("/") || /^[a-z]:/i.test(p)) return null;
  const dir = p.endsWith("/");
  p = path.posix.normalize(p);
  if (p === "." || p.startsWith("../") || p === "..") return null;
  p = p.replace(/\/+$/, "");
  return dir ? `${p}/` : p;
}

const strings = (v: unknown, max: number, clean: (x: unknown) => string | null): string[] =>
  Array.isArray(v)
    ? [...new Set(v.map(clean).filter((x): x is string => x !== null && x !== ""))].slice(0, max)
    : [];

const word = (x: unknown): string | null =>
  typeof x === "string" && /^[\w.:-]{1,80}$/.test(x.trim()) ? x.trim() : null;

/** Parse the manifest's JSON; null-free and bounded. */
export function parseFeatureMapManifest(raw: string): ManifestResult {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ok: false, error: "The feature map file isn't valid JSON" };
  }
  if (typeof data !== "object" || data === null || Array.isArray(data))
    return { ok: false, error: "The feature map file isn't an object" };
  const o = data as Record<string, unknown>;
  const seen = new Set<string>();
  const features: ManifestFeature[] = [];
  for (const entry of Array.isArray(o.features) ? o.features : []) {
    if (features.length >= MAX_FEATURES) break;
    if (typeof entry !== "object" || entry === null) continue;
    const f = entry as Record<string, unknown>;
    const id = typeof f.id === "string" ? f.id.trim().toLowerCase() : "";
    const name = text(f.name, NAME_MAX);
    if (!ID.test(id) || id === "uncharted" || id.startsWith("hub") || !name || seen.has(id))
      continue;
    seen.add(id);
    features.push({
      id,
      name,
      area: text(f.area, AREA_MAX) || "Features",
      say: text(f.say, SAY_MAX),
      files: strings(f.files, MAX_FEATURE_FILES, cleanRepoPath),
      links: strings(f.links, 12, (x) => (typeof x === "string" ? x.trim().toLowerCase() : null)),
      commands: strings(f.commands, 40, word),
      logs: strings(f.logs, 12, word),
    });
  }
  const ids = new Set(features.map((f) => f.id));
  return {
    ok: true,
    value: {
      features: features.map((f) => ({
        ...f,
        links: f.links.filter((l) => l !== f.id && ids.has(l)),
      })),
      hubs: strings(o.hubs, MAX_HUBS, cleanRepoPath).filter((p) => !p.endsWith("/")),
      ignore: strings(o.ignore, 50, cleanRepoPath),
    },
  };
}

/** The manifest at the project root; null when there's none. */
export async function readFeatureMapManifest(root: string): Promise<ManifestResult | null> {
  const file = path.join(root, FEATURE_MAP_FILE);
  try {
    const stat = await fs.lstat(file);
    if (!stat.isFile()) return { ok: false, error: "The feature map file isn't a regular file" };
    if (stat.size > MAX_FILE_BYTES) return { ok: false, error: "The feature map file is too big" };
    return parseFeatureMapManifest(await fs.readFile(file, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    return { ok: false, error: "The feature map file can't be read" };
  }
}
