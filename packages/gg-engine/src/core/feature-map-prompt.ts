import type { FeatureMapFeature } from "@kenkaiiii/gg-protocol";
import { FEATURE_MAP_FILE } from "./feature-map-manifest.js";
import type { ProjectRule } from "./feature-map-rules.js";

// The requests behind the map's keys. Build map asks the agent to write the feature list itself,
// early and area by area: each write is a tool edit the map re-checks, so it fills in live.

const SHOWN_PATHS = 12;

export function featureMapBuildPrompt(options: {
  readonly rules?: readonly ProjectRule[];
  /** The project already has a map: bring it up to date instead. */
  readonly update?: boolean;
}): string {
  const rules = options.rules ?? [];
  const has = (id: ProjectRule["id"]): boolean => rules.some((r) => r.id === id);
  const extra = [
    has("bridge") || has("handler")
      ? `- \`commands\`: the names of the entry points this feature adds inside shared files (for example Tauri commands it registers), so the map can check them against the project's rules.`
      : null,
    has("log")
      ? `- \`logs\`: the component names (the \`[name]\` in a line of ${rules.find((r) => r.id === "log")?.names[0] ?? "the app log"}) whose entries belong to this feature.`
      : null,
  ].filter(Boolean);
  return [
    options.update
      ? `Update this project's feature map in \`${FEATURE_MAP_FILE}\` at the project root: add features that are missing, fix files that moved, and drop what no longer exists. Keep ids that are still right.`
      : `Build a feature map of this project: write \`${FEATURE_MAP_FILE}\` at the project root listing every user-facing feature and the files that make it.`,
    "",
    "Write the file early, with the first area you understand, then extend it area by area as you read on: the app shows the map filling in after each write. Read the code (start from the entry points and routes), don't guess.",
    "",
    "The file is JSON:",
    "```json",
    `{ "features": [{ "id": "checkout", "name": "Checkout", "area": "Shop", "say": "Takes payment and confirms the order.", "files": ["src/checkout/", "src/api/pay.ts"], "links": ["cart"] }], "hubs": ["src/App.tsx"], "ignore": ["mockups/"] }`,
    "```",
    "- `id`: short, lowercase, dashes. `name`: what users call it, two or three words. `area`: a group of related features, used as the column it's drawn in (two to five areas in all).",
    "- `say`: one plain sentence on what it does for the user.",
    "- `files`: repo-relative paths; a path ending in `/` takes every file under it. List the feature's own source files, not tests. Files you leave out are placed by what imports them.",
    "- `links`: ids of features it works with.",
    "- `hubs`: at most four shared files most features pass through (an app shell, an API client, a router), in call order.",
    "- `ignore`: folders that aren't part of the product (mockups, vendored code, generated output).",
    ...extra,
    "",
    "Aim for 8 to 30 features. Don't change any other file. When it's done, say in one line how many features and areas you found.",
  ].join("\n");
}

export function featureMapExplainPrompt(feature: {
  readonly name: string;
  readonly role: FeatureMapFeature["role"];
  readonly paths: readonly string[];
}): string {
  const shown = feature.paths
    .slice(0, SHOWN_PATHS)
    .map((p) => `\`${p}\``)
    .join(", ");
  const more =
    feature.paths.length > SHOWN_PATHS ? ` and ${feature.paths.length - SHOWN_PATHS} more` : "";
  if (feature.role === "hub")
    return `Explain what ${shown} does for the features that pass through it: which parts are shared, which belong to one feature, and where a change is most likely to ripple. Keep it short.`;
  if (feature.role === "uncharted")
    return `These files aren't part of any feature on the map yet: ${shown}${more}. Say what each group of them does, and which feature in \`${FEATURE_MAP_FILE}\` each belongs to (or whether it's a feature of its own). Don't change any files.`;
  return `Walk me through how ${feature.name} works, from what the user does to where it ends up. Use its files (${shown}${more}), keep it short, and point out anything surprising.`;
}
