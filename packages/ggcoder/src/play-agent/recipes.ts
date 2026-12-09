/** Standing instructions for a kind of job; the captain picks one on start_job. */
export type RecipeId = "ci" | "pr" | "release" | "deps" | "issues";

export const RECIPE_IDS: readonly RecipeId[] = ["ci", "pr", "release", "deps", "issues"];

/**
 * GG's job recipes. A recipe's text goes in front of the job itself, never in
 * the coder's system prompt, so the cached prompt stays the same for every job.
 */
export const RECIPES: Readonly<Record<RecipeId, string>> = {
  ci: "Keep CI green. Read the failed run's log (gh run view <id> --log-failed), find the cause, fix it in the code (never by skipping or weakening tests), run the failing check locally, and say what changed. Ask before pushing.",
  pr: "Answer pull request activity. Check out the branch, address each review point or resolve the conflicts with its base, run the checks, and say what changed and what still needs the user. Ask before pushing.",
  release:
    "Prepare a release: gather what changed since the last tag, write the changelog and version bump the project's release steps call for, and run its checks. Ask before tagging, publishing or pushing.",
  deps: "Keep dependencies current: check for updates and security advisories, read the changelogs for breaking changes, and propose upgrades with the checks that prove them. Ask before adding or upgrading any dependency.",
  issues:
    "Triage GitHub issues with gh: reproduce bugs where you can, find duplicates, suggest labels and a priority, and point at the code involved. Draft replies, but ask before posting, labelling or closing anything.",
};

/** The job as the coder receives it: the recipe's instructions first, when there is one. */
export function withRecipe(text: string, recipe?: RecipeId): string {
  return recipe ? `${RECIPES[recipe]}\n\n---\n\n${text}` : text;
}
