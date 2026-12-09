/** Code windows only: a goal or chat has no web app of its own to preview. One rule for the key,
 *  the panel and the hook, so the key never opens a panel that isn't there. */
export function livePreviewAvailable(
  mode: string,
  needsProject: boolean,
  state: { goal?: unknown } | null,
): boolean {
  return mode === "code" && !needsProject && state !== null && !state.goal;
}
