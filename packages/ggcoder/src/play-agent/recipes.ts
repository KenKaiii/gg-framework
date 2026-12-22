/** Standing instructions for a kind of job; the captain picks one on start_job. */
export type RecipeId = "ci" | "pr" | "release" | "deps" | "issues";

export const RECIPE_IDS: readonly RecipeId[] = ["ci", "pr", "release", "deps", "issues"];

/**
 * GG's job recipes. A recipe's text goes in front of the job itself, never in
 * the coder's system prompt, so the cached prompt stays the same for every job.
 */
export const RECIPES: Readonly<Record<RecipeId, string>> = {
  ci: "Keep CI green. Read the failed run's log (gh run view <id> --log-failed), find the cause and fix it in the code, never by skipping or weakening tests. If the failure isn't the code's fault (a flaky test, an outage), say so with the evidence instead of patching around it. Run the failing check locally, then commit and push. GG Coder asks the user before the push runs, so don't ask as well. Say what changed and whether the new run passed.",
  pr: "Answer pull request activity. Check out the branch, address each review point or resolve the conflicts with its base, and run the checks. If you disagree with a point, say why instead of changing the code to please. Then commit and push. GG Coder asks the user before the push runs, so don't ask as well. Ask before posting any reply on GitHub. Say what changed, point by point, and what still needs the user.",
  release:
    "Prepare a release: gather what changed since the last tag, follow the project's own release steps for the changelog and version bump, and run its checks. Ask before tagging or publishing, showing the version and the changelog. GG Coder asks the user itself before a push runs.",
  deps: "Keep dependencies current: check for updates and security advisories, and read the changelogs for breaking changes that touch this code. Ask before adding or upgrading any dependency, as one list: security fixes first, with the risk of each and your pick. Upgrade only what the user picks, in one command where you can since each one pauses for approval, run the checks, and say what passed.",
  issues:
    "Triage GitHub issues with gh: reproduce bugs where you can, find duplicates, suggest labels and a priority, and point at the code involved. Draft replies, but ask before posting, labelling or closing anything.",
};

/** The job as the coder receives it: the recipe's instructions first, when there is one. */
export function withRecipe(text: string, recipe?: RecipeId): string {
  return recipe ? `${RECIPES[recipe]}\n\n---\n\n${text}` : text;
}
