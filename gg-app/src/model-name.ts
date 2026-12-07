import type { ModelOption } from "./agent";

/**
 * Resolve a model id to its friendly registry name for display (footer +
 * menus). The wire id (e.g. "gemini-3-flash") is an implementation detail —
 * users see the name (e.g. "Gemini 3.5 Flash"). Falls back to the id when the
 * model isn't in the list yet, and to an ellipsis when there's no id at all.
 */
export function modelDisplayName(
  models: readonly ModelOption[],
  id: string | undefined | null,
): string {
  if (!id) return "\u2026";
  return models.find((m) => m.id === id)?.name ?? id;
}

// The provider's logo already says whose model it is, so a brand that leads a
// family name ("Claude Opus 5.5") is dropped from the label. Only before a
// word: "Gemini 4 Argon" and "Grok 4.7" keep theirs, or nothing would be left.
const BRAND_LEAD = /^(Claude)\s+(?=[A-Za-z]{3,})/;

/** The name as shown beside its provider's logo: "Opus 5.5" for "Claude Opus 5.5". */
export function shortModelName(name: string): string {
  return name.replace(BRAND_LEAD, "");
}

/** The brand `shortModelName` dropped, for screen readers ("Claude"), or "". */
export function droppedBrand(name: string): string {
  return BRAND_LEAD.exec(name)?.[1] ?? "";
}

/** `modelDisplayName`, shortened for a label beside the provider's logo. */
export function modelShortName(
  models: readonly ModelOption[],
  id: string | undefined | null,
): string {
  return shortModelName(modelDisplayName(models, id));
}
