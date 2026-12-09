// The Feature map: the project's features as boxes, each with what's wrong in plain words.

/** How bad a finding is: it breaks something, it's risky, or it's a tidy-up. */
export type FeatureMapTone = "breaks" | "risky" | "tidy";

// prettier-ignore
export type FeatureMapKind =
  | "errors" | "unwired" | "race" | "bypass" | "windows" | "fragile"
  | "a11y" | "lightmode" | "atrest" | "handrolled" | "spread" | "split" | "complex" | "untested" | "coupled" | "copied"
  | "prompt" | "models" | "twice" | "offtheme" | "layering" | "inline" | "voice" | "heavydep" | "unused" | "todo";

/** One finding, and the exact request that fixes it. */
export interface FeatureMapAction {
  /** Stable across re-checks: the same problem keeps its id. */
  readonly id: string;
  readonly kind: FeatureMapKind;
  /** Higher is worse; the box leads with its worst. */
  readonly weight: number;
  /** What it's about, short: a file, a class, a helper. */
  readonly subject: string;
  readonly label: string;
  /** The evidence, in a few words. */
  readonly why: string;
  /** The request the agent runs. */
  readonly ask: string;
  /** Repo-relative files the request targets. */
  readonly files: readonly string[];
  /** The CLAUDE.md (or AGENTS.md) line this finding follows, for project rules. */
  readonly rule: string | null;
}

/** One box on the map: a feature, a shared file every feature passes through, or what no feature lists. */
export interface FeatureMapFeature {
  readonly id: string;
  readonly name: string;
  /** The column it's drawn in ("Work", "Helpers"…); empty for shared files. */
  readonly area: string;
  /** One line on what it does. */
  readonly say: string;
  readonly role: "feature" | "hub" | "uncharted";
  readonly files: number;
  readonly lines: number;
  /** The busiest file's branch count. */
  readonly maxBranches: number;
  readonly tested: number;
  readonly testable: number;
  /** ISO date its least recently changed file last changed; null without history. */
  readonly oldestChange: string | null;
  /** Repo-relative paths, capped. */
  readonly paths: readonly string[];
  /** Feature ids this one works with. */
  readonly links: readonly string[];
  /** Worst first, capped. */
  readonly actions: readonly FeatureMapAction[];
  /** The request behind "Explain how it works". */
  readonly explain: string;
}

/** `none`: no map built yet. `unavailable`: this project can't be mapped (see reason). */
export type FeatureMapState = "none" | "ready" | "unavailable";

export interface FeatureMapSnapshot {
  readonly state: FeatureMapState;
  /** Why it can't be mapped, in plain words. */
  readonly reason: string | null;
  /** ISO time of the last check. */
  readonly checkedAt: string;
  /** Short HEAD commit; null outside Git. */
  readonly commit: string | null;
  /** Files read for this map. */
  readonly scanned: number;
  /** The project hit a size bound; part of it was mapped. */
  readonly truncated: boolean;
  readonly features: readonly FeatureMapFeature[];
  /** CLAUDE.md (or AGENTS.md) lines the map follows as project rules. */
  readonly rules: readonly string[];
  /** The request behind "Build map" (and "Update the map"). */
  readonly buildPrompt: string;
}

export interface FeatureMapActRequest {
  readonly featureId: string;
  readonly actionId: string;
}

export interface FeatureMapActResponse {
  readonly ok: boolean;
}
