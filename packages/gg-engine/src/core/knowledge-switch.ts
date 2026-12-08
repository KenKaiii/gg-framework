/**
 * Per-user, per-project switch that leaves `.gg/knowledge/` out of the prompt
 * without deleting it. Kept in `~/.gg` so it never changes a teammate's setup.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { getAppPaths } from "@kenkaiiii/gg-core";
import { atomicWrite } from "./session-storage.js";

const FILE_NAME = "knowledge-off.json";

function switchFile(): string {
  return path.join(getAppPaths().agentDir, FILE_NAME);
}

// Windows paths are case-insensitive, so keys are lower-cased there.
export function projectKey(cwd: string): string {
  const resolved = path.resolve(cwd);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

async function readOffProjects(): Promise<string[]> {
  try {
    const parsed: unknown = JSON.parse(await fs.readFile(switchFile(), "utf-8"));
    const projects = (parsed as { projects?: unknown } | null)?.projects;
    if (!Array.isArray(projects)) return [];
    return projects.filter((entry): entry is string => typeof entry === "string");
  } catch {
    // Missing or corrupt: knowledge stays on.
    return [];
  }
}

export async function isKnowledgeOff(cwd: string): Promise<boolean> {
  return (await readOffProjects()).includes(projectKey(cwd));
}

export async function setKnowledgeOff(cwd: string, off: boolean): Promise<void> {
  const key = projectKey(cwd);
  const current = await readOffProjects();
  if (current.includes(key) === off) return;
  const projects = off ? [...current, key] : current.filter((entry) => entry !== key);
  const file = switchFile();
  await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  await atomicWrite(file, `${JSON.stringify({ projects }, null, 2)}\n`);
}
