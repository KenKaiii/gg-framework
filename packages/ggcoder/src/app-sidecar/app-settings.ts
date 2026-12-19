import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { Provider, ThinkingLevel } from "@kenkaiiii/gg-ai";
import type { KenModelPref } from "@kenkaiiii/gg-engine/internal/core/ken-model.js";
import {
  SettingsManager,
  type Settings,
} from "@kenkaiiii/gg-engine/internal/core/settings-manager.js";
import {
  getModel,
  log,
  parseLocalModelId,
  withFileLock,
  withoutPaidTier,
} from "@kenkaiiii/gg-core";
import {
  APP_MARKER_CUSTOM_KIND,
  type AppMarkerPayload,
  type SessionManager,
} from "@kenkaiiii/gg-engine/internal/core/session-manager.js";
import { atomicWrite } from "@kenkaiiii/gg-engine/internal/core/session-storage.js";

export const ALL_PROVIDERS: Provider[] = [
  // US
  "anthropic",
  "openai",
  "gemini",
  "xai",
  // China
  "moonshot",
  "glm",
  "minimax",
  "xiaomi",
  "deepseek",
  // Open-community gateway, before the provider-agnostic one
  "huggingface",
  // OpenCode Console: the Go subscription, then pay-as-you-go
  "opencode-go",
  "opencode",
  // Japan, then provider-agnostic gateway last
  "sakana",
  "openrouter",
];

// ── gg-app settings (~/.gg/gg-app.json) ────────────────────
// App-specific, separate from the shared ggcoder settings file so the desktop
// app's preferences never collide with the CLI's.

// Starting point for new conversations, not a live session's selection.
export interface ProjectModelPrefs {
  provider: Provider;
  model: string;
  thinkingEnabled?: boolean;
  thinkingLevel?: ThinkingLevel;
}

// The header is the starting pick. Later switches are recorded even before the first prompt.
export function sessionModelPrefs(
  checkpoint: Awaited<ReturnType<SessionManager["load"]>>,
): ProjectModelPrefs | undefined {
  const { header, entries } = checkpoint;
  let provider: unknown = header.provider;
  let model: unknown = header.model;
  let level: unknown = header.thinkingLevel;
  for (const entry of entries) {
    if (entry.type === "thinking_level_change") {
      level = entry.level === "off" ? null : entry.level;
    } else if (entry.type === "model_change") {
      provider = entry.provider;
      model = entry.model;
    } else if (entry.type === "custom" && entry.kind === APP_MARKER_CUSTOM_KIND) {
      const marker = entry.data as Partial<AppMarkerPayload> | null;
      if (marker?.kind !== "model_switch" || typeof marker.data?.to !== "string") continue;
      model = marker.data.to;
      provider = marker.data.provider;
    }
  }
  if (typeof model !== "string") return undefined;
  const safe = withoutPaidTier(model);
  const owner = parseLocalModelId(safe) ? "local" : getModel(safe)?.provider;
  if (!owner || owner !== provider) return undefined;
  const prefs: ProjectModelPrefs = { provider: owner, model: safe };
  if (level === null) prefs.thinkingEnabled = false;
  else if (
    typeof level === "string" &&
    ["low", "medium", "high", "xhigh", "max", "ultra"].includes(level)
  ) {
    prefs.thinkingEnabled = true;
    prefs.thinkingLevel = level as ThinkingLevel;
  }
  return prefs;
}

export interface AppSettings {
  /** Folder new projects are created inside. Defaults to ~/gg-projects. */
  projectsRoot: string;
  /** Defaults keyed by normalized project cwd; absent → global settings → provider default. */
  projectModels?: Record<string, ProjectModelPrefs>;
  /** Autopilot (auto-review) on/off keyed by normalized project cwd. Per-window
   *  (one window = one cwd); absent/false → off. Restored on boot. */
  /** Projects whose pull requests get their latest Proof (screenshots on the gg-proof branch). */
  proofPublish?: string[];
  autopilot?: Record<string, boolean>;
  /** Ken's model override keyed by normalized project cwd. Absent → Ken follows
   *  GG Coder's model (the historical behavior). Set → Ken (chat + autopilot)
   *  uses this model regardless of GG Coder's. */
  kenModels?: Record<string, KenModelPref>;
  /** Extra folders scanned for projects alongside `projectsRoot`. */
  projectRoots?: string[];
  /** Project paths dismissed from the picker, as normalized cwds. */
  hiddenProjects?: string[];
  /** Projects (normalized cwds) where the user's own `!` commands run without asking. */
  shellTrusted?: string[];
  /** TLDR mode: short replies in every Code session, app-wide (default off). */
  tldr?: boolean;
}

function stringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out = value.filter((v): v is string => typeof v === "string" && v.trim().length > 0);
  return out.length > 0 ? out : undefined;
}

export function appSettingsFile(): string {
  return path.join(os.homedir(), ".gg", "gg-app.json");
}

function defaultProjectsRoot(): string {
  return path.join(os.homedir(), "gg-projects");
}

/** Normalize a project cwd to a stable settings key so trailing slashes /
 *  relative segments collapse — the same project always maps to one entry. */
export function projectModelKey(cwd: string): string {
  return path.resolve(cwd);
}

export async function loadAppSettings(): Promise<AppSettings> {
  try {
    const parsed = JSON.parse(await fs.readFile(appSettingsFile(), "utf-8")) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { projectsRoot: defaultProjectsRoot() };
    }
    const raw = parsed as Partial<AppSettings>;
    return {
      // Keep every key this module doesn't own (localEndpoints, fields a newer
      // app version or the Rust side writes) so a save never drops them.
      ...raw,
      projectsRoot:
        typeof raw.projectsRoot === "string" && raw.projectsRoot.trim()
          ? raw.projectsRoot
          : defaultProjectsRoot(),
      // Preserve the per-project map verbatim (validated + written by the
      // model/thinking handlers below).
      projectModels:
        raw.projectModels && typeof raw.projectModels === "object" ? raw.projectModels : undefined,
      autopilot: raw.autopilot && typeof raw.autopilot === "object" ? raw.autopilot : undefined,
      kenModels: raw.kenModels && typeof raw.kenModels === "object" ? raw.kenModels : undefined,
      projectRoots: stringArray(raw.projectRoots),
      hiddenProjects: stringArray(raw.hiddenProjects),
      shellTrusted: stringArray(raw.shellTrusted),
      tldr: raw.tldr === true ? true : undefined,
    };
  } catch {
    return { projectsRoot: defaultProjectsRoot() };
  }
}

async function saveAppSettings(settings: AppSettings): Promise<void> {
  await fs.mkdir(path.dirname(appSettingsFile()), { recursive: true });
  await atomicWrite(appSettingsFile(), JSON.stringify(settings, null, 2));
}

/**
 * Read-modify-write gg-app.json under the shared file lock, so two windows
 * saving at once (or a local-endpoint save racing a model save) can't lose
 * each other's change. Every settings write in the sidecar goes through here.
 */
export async function updateAppSettings<T = void>(
  mutate: (settings: AppSettings) => T | Promise<T>,
): Promise<T> {
  await fs.mkdir(path.dirname(appSettingsFile()), { recursive: true });
  return withFileLock(appSettingsFile(), async () => {
    const s = await loadAppSettings();
    const result = await mutate(s);
    await saveAppSettings(s);
    return result;
  });
}

/** Read this project's persisted model/thinking prefs, if any. */
export async function loadProjectModelPrefs(cwd: string): Promise<ProjectModelPrefs | undefined> {
  const s = await loadAppSettings();
  const prefs = s.projectModels?.[projectModelKey(cwd)];
  // A paid tier (Claude fast mode) never comes back on its own: a restored or
  // new session starts on the standard model and the user opts in again.
  return prefs ? { ...prefs, model: withoutPaidTier(prefs.model) } : undefined;
}

/** Persist this project's model/thinking prefs via read-modify-write so the rest
 *  of the settings file (projectsRoot, other projects' entries) is preserved. */
export async function saveProjectModelPrefs(
  cwd: string,
  prefs: ProjectModelPrefs,
  thinkingOnly = false,
): Promise<void> {
  const key = projectModelKey(cwd);
  const safe = { ...prefs, model: withoutPaidTier(prefs.model) };
  await updateAppSettings((s) => {
    // A reasoning change in an older conversation isn't a model selection for the next one.
    const current = s.projectModels?.[key];
    if (thinkingOnly && current && current.model !== safe.model) return;
    s.projectModels = { ...(s.projectModels ?? {}), [key]: safe };
  });
}

/** Read this project's persisted Ken model override, if any. */
export async function loadKenModelPref(cwd: string): Promise<KenModelPref | undefined> {
  const s = await loadAppSettings();
  const pref = s.kenModels?.[projectModelKey(cwd)];
  return pref ? { ...pref, model: withoutPaidTier(pref.model) } : undefined;
}

/** Persist (or with null, clear) this project's Ken model override via
 *  read-modify-write so the rest of the settings file is preserved. */
export async function saveKenModelPref(cwd: string, pref: KenModelPref | null): Promise<void> {
  const key = projectModelKey(cwd);
  await updateAppSettings((s) => {
    const next = { ...(s.kenModels ?? {}) };
    if (pref) next[key] = pref;
    else delete next[key];
    s.kenModels = next;
  });
}

/** Read this project's persisted autopilot flag (default off). */
export async function loadAutopilot(cwd: string): Promise<boolean> {
  const s = await loadAppSettings();
  return s.autopilot?.[projectModelKey(cwd)] ?? false;
}

/** Persist this project's autopilot flag via read-modify-write so the rest of
 *  the settings file (projectsRoot, model map, other projects) is preserved. */
export async function saveAutopilot(cwd: string, enabled: boolean): Promise<void> {
  const key = projectModelKey(cwd);
  await updateAppSettings((s) => {
    s.autopilot = { ...(s.autopilot ?? {}), [key]: enabled };
  });
}

/** Whether TLDR mode is on (app-wide, default off). */
export async function loadTldr(): Promise<boolean> {
  return (await loadAppSettings()).tldr === true;
}

export async function saveTldr(on: boolean): Promise<void> {
  await updateAppSettings((s) => {
    s.tldr = on ? true : undefined;
  });
}

/** Whether pull requests from this project get its latest Proof (default off). */
export async function loadProofPublish(cwd: string): Promise<boolean> {
  const s = await loadAppSettings();
  return s.proofPublish?.includes(projectModelKey(cwd)) ?? false;
}

export async function saveProofPublish(cwd: string, enabled: boolean): Promise<void> {
  const key = projectModelKey(cwd);
  await updateAppSettings((s) => {
    const rest = (s.proofPublish ?? []).filter((p) => p !== key);
    s.proofPublish = enabled ? [...rest, key] : rest.length > 0 ? rest : undefined;
  });
}

/** Whether the user's own `!` commands in this project run without asking. */
export async function loadShellTrusted(cwd: string): Promise<boolean> {
  const s = await loadAppSettings();
  return s.shellTrusted?.includes(projectModelKey(cwd)) ?? false;
}

export async function saveShellTrusted(cwd: string, trusted: boolean): Promise<void> {
  const key = projectModelKey(cwd);
  await updateAppSettings((s) => {
    const rest = (s.shellTrusted ?? []).filter((p) => p !== key);
    s.shellTrusted = trusted ? [...rest, key] : rest.length > 0 ? rest : undefined;
  });
}

/**
 * Persist the active model selection to ~/.gg/settings.json so it survives app
 * restarts. Mirrors the CLI's handleModelSelect persistence (App.tsx).
 */
export async function persistModelSelection(
  settingsFile: string,
  provider: Provider,
  model: string,
): Promise<void> {
  try {
    const sm = new SettingsManager(settingsFile);
    await sm.load();
    await sm.set("defaultProvider", provider as Settings["defaultProvider"]);
    // Never persist a paid tier as the default every new session boots with.
    await sm.set("defaultModel", withoutPaidTier(model));
  } catch (err) {
    log("WARN", "app-sidecar", "failed to persist model selection", { err: String(err) });
  }
}

/**
 * Persist the thinking level to ~/.gg/settings.json so it survives app restarts.
 * Mirrors the CLI's handleToggleThinking persistence (App.tsx).
 */
export async function persistThinkingLevel(
  settingsFile: string,
  level: ThinkingLevel | undefined,
): Promise<void> {
  try {
    const sm = new SettingsManager(settingsFile);
    await sm.load();
    await sm.set("thinkingEnabled", !!level);
    if (level) await sm.set("thinkingLevel", level);
  } catch (err) {
    log("WARN", "app-sidecar", "failed to persist thinking level", { err: String(err) });
  }
}

// ── History reconstruction types ──────────────────────────
// Mirrors HistoryEntry in gg-app/src/agent.ts — the wire shape the webview
// receives from GET /history. Fields beyond role/text carry the transcript
