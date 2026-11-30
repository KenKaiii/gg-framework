// Pure helpers for the app's preview panel: page groups for the strip, which
// page a file the agent writes renders, and sizes for the scaled frames.
import type { LivePreviewPage } from "./agent";

export interface PageGroup {
  label: string;
  pages: LivePreviewPage[];
}

/** The strip's groups, in route order. Groups of one page join a leading "Pages" group. */
export function groupPages(pages: readonly LivePreviewPage[]): PageGroup[] {
  const counts = new Map<string, number>();
  for (const p of pages) counts.set(p.group, (counts.get(p.group) ?? 0) + 1);
  const groups = new Map<string, LivePreviewPage[]>();
  for (const p of pages) {
    const label = p.group && (counts.get(p.group) ?? 0) > 1 ? p.group : "Pages";
    const list = groups.get(label) ?? [];
    list.push(p);
    groups.set(label, list);
  }
  const out = [...groups].map(([label, list]) => ({ label, pages: list }));
  // "Pages" holds Home, so it leads.
  return out.sort((a, b) => Number(b.label === "Pages") - Number(a.label === "Pages"));
}

const norm = (p: string): string => p.replace(/\\/g, "/").replace(/\/+$/, "");

/** The pages a file renders: `file` may be absolute or relative to the project. */
export function pagesForFile(
  pages: readonly LivePreviewPage[],
  file: string,
  cwd: string,
): LivePreviewPage[] {
  let rel = norm(file);
  const root = norm(cwd);
  if (root && rel.toLowerCase().startsWith(`${root.toLowerCase()}/`))
    rel = rel.slice(root.length + 1);
  rel = rel.replace(/^\.\//, "");
  return pages.filter((p) => p.file === rel);
}

/** Every file path in a write or edit tool's arguments (`file_path`, or nested under `edits`/`files`). */
export function filePathsIn(args: unknown): string[] {
  const out = new Set<string>();
  const visit = (v: unknown, depth: number): void => {
    if (depth > 3 || typeof v !== "object" || v === null) return;
    if (Array.isArray(v)) {
      for (const item of v) visit(item, depth + 1);
      return;
    }
    const o = v as Record<string, unknown>;
    for (const key of ["file_path", "path", "notebook_path"]) {
      if (typeof o[key] === "string" && o[key]) out.add(o[key]);
    }
    for (const key of ["edits", "files"]) visit(o[key], depth + 1);
  };
  visit(args, 0);
  return [...out];
}

/** Tools that change files, across GG's own and Claude Code's names. */
export const isWriteTool = (name: string): boolean =>
  /^(write|edit|multi_?edit|notebook_?edit|str_replace_based_edit_tool)$/i.test(name);

export type Viewport = "desktop" | "tablet" | "phone";

export const VIEWPORTS: Readonly<Record<Viewport, { width: number; height: number }>> = {
  desktop: { width: 1280, height: 800 },
  tablet: { width: 820, height: 1000 },
  phone: { width: 390, height: 780 },
};

/** The scale that fits a page into the stage with `pad` around it; never above 100%. */
export function fitScale(
  stage: { width: number; height: number },
  page: { width: number; height: number },
  pad = 16,
): number {
  const s = Math.min(
    (stage.width - pad * 2) / page.width,
    (stage.height - pad * 2) / page.height,
    1,
  );
  return Math.max(0.05, Number.isFinite(s) ? s : 0.05);
}

/** A thumbnail's box and scale: shorter in a short panel, taller for portrait pages. */
export function thumbSize(
  page: { width: number; height: number },
  short: boolean,
): { width: number; height: number; scale: number } {
  const portrait = page.height > page.width;
  const height = portrait ? (short ? 64 : 92) : short ? 44 : 64;
  const scale = height / page.height;
  return { width: Math.round(page.width * scale), height, scale };
}

/** The address bar's text for a framed page: its path and query. */
export function routeOf(url: string): string {
  try {
    const u = new URL(url);
    return `${u.pathname}${u.search}`;
  } catch {
    return url;
  }
}

/** The listed page a framed address shows, by its path (a trailing slash doesn't count). */
export function pageForUrl(pages: readonly LivePreviewPage[], url: string): LivePreviewPage | null {
  let path: string;
  try {
    path = new URL(url).pathname;
  } catch {
    return null;
  }
  const trimmed = path.length > 1 ? path.replace(/\/+$/, "") : path;
  return pages.find((p) => p.route === trimmed) ?? null;
}

/** A picked element's chip, as the transcript shows it: `<button> Pay $48`. */
export const pickedLabel = (element: { tag: string; text: string }): string =>
  `<${element.tag}> ${element.text.replace(/\s+/g, " ").trim()}`.trim();

/** The framed page's address on the dev server itself, which is what the agent edits. */
export function devUrlFor(url: string, target: string | null | undefined): string {
  try {
    const u = new URL(url);
    return target ? new URL(`${u.pathname}${u.search}${u.hash}`, target).href : url;
  } catch {
    return url;
  }
}

export const ZOOM_MIN = 0.1;
export const ZOOM_MAX = 3;
/** Where the zoom keys stop, so a few presses land on round numbers. */
export const ZOOM_STEPS: readonly number[] = [
  0.1, 0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.25, 1.5, 2, 3,
];

export const clampZoom = (z: number): number => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));

/** The next zoom step in or out from `scale` (which may sit between steps after a pinch). */
export function stepZoom(scale: number, dir: 1 | -1): number {
  if (dir > 0) return ZOOM_STEPS.find((s) => s > scale + 0.005) ?? ZOOM_MAX;
  return [...ZOOM_STEPS].reverse().find((s) => s < scale - 0.005) ?? ZOOM_MIN;
}
