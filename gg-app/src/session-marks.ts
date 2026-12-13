import { useSyncExternalStore } from "react";

// Pinned and archived sessions, pinned projects, the user's own sections and
// how the list is grouped and sorted: how the sidebar orders and hides its rows,
// kept on this computer and shared by every window (localStorage, synced by the
// `storage` event). The session files themselves are untouched.

const PINNED_KEY = "gg-sidebar-pinned";
const ARCHIVED_KEY = "gg-sidebar-archived";
const SHOW_ARCHIVED_KEY = "gg-sidebar-show-archived";
const PINNED_PROJECTS_KEY = "gg-sidebar-pinned-projects";
const SECTIONS_KEY = "gg-sidebar-sections";
const VIEW_KEY = "gg-sidebar-view";
const STORE_KEYS = [
  PINNED_KEY,
  ARCHIVED_KEY,
  SHOW_ARCHIVED_KEY,
  PINNED_PROJECTS_KEY,
  SECTIONS_KEY,
  VIEW_KEY,
];

/** A section the user made: a name and the sessions (or goals) moved into it. */
export interface SidebarSection {
  readonly id: string;
  readonly name: string;
  /** Session keys (`sessionKey`) or goal pin keys, in the order they were moved in. */
  readonly keys: readonly string[];
}

/** How the list is laid out: by project or one list, by last activity or by creation. */
export interface SidebarLayout {
  readonly group: "project" | "none";
  readonly sort: "active" | "created";
}

export const DEFAULT_LAYOUT: SidebarLayout = { group: "project", sort: "active" };
export const SECTION_NAME_MAX = 40;

export interface SessionMarks {
  readonly pinned: ReadonlySet<string>;
  readonly archived: ReadonlySet<string>;
  /** Archived rows are listed (dimmed) instead of hidden. */
  readonly showArchived: boolean;
  /** Project folders listed under Pinned, in the order the user put them. */
  readonly pinnedProjects: readonly string[];
  /** The user's sections, in the order they were made; a key sits in at most one. */
  readonly sections: readonly SidebarSection[];
  readonly view: SidebarLayout;
}

/** One session whatever its storage: an archive (`.jsonl.gz`) opens as its plain `.jsonl`. */
export const sessionKey = (p: string): string =>
  p.replace(/[\\/]+$/, "").replace(/\.jsonl\.gz$/, ".jsonl");

export const NO_MARKS: SessionMarks = {
  pinned: new Set(),
  archived: new Set(),
  showArchived: false,
  pinnedProjects: [],
  sections: [],
  view: DEFAULT_LAYOUT,
};

function readSet(key: string): Set<string> {
  try {
    const raw = JSON.parse(localStorage.getItem(key) ?? "[]") as unknown;
    return new Set(Array.isArray(raw) ? raw.filter((p): p is string => typeof p === "string") : []);
  } catch {
    return new Set();
  }
}

function readJson(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null") as unknown;
  } catch {
    return null;
  }
}

/** Stored sections are untrusted: malformed entries are dropped, and a key keeps its first section. */
function readSections(): SidebarSection[] {
  const raw = readJson(SECTIONS_KEY);
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const ids = new Set<string>();
  const out: SidebarSection[] = [];
  for (const s of raw as unknown[]) {
    if (typeof s !== "object" || s === null) continue;
    const { id, name, keys } = s as Record<string, unknown>;
    if (typeof id !== "string" || !id || ids.has(id) || typeof name !== "string") continue;
    const clean = cleanName(name);
    if (!clean || !Array.isArray(keys)) continue;
    const own = (keys as unknown[]).filter(
      (k): k is string => typeof k === "string" && !seen.has(k),
    );
    own.forEach((k) => seen.add(k));
    ids.add(id);
    out.push({ id, name: clean, keys: own });
  }
  return out;
}

function readView(): SidebarLayout {
  const raw = readJson(VIEW_KEY);
  if (typeof raw !== "object" || raw === null) return DEFAULT_LAYOUT;
  const v = raw as Record<string, unknown>;
  return {
    group: v.group === "none" ? "none" : "project",
    sort: v.sort === "created" ? "created" : "active",
  };
}

function read(): SessionMarks {
  try {
    return {
      pinned: readSet(PINNED_KEY),
      archived: readSet(ARCHIVED_KEY),
      showArchived: localStorage.getItem(SHOW_ARCHIVED_KEY) === "1",
      pinnedProjects: [...readSet(PINNED_PROJECTS_KEY)],
      sections: readSections(),
      view: readView(),
    };
  } catch {
    return NO_MARKS;
  }
}

let marks: SessionMarks | null = null;
const listeners = new Set<() => void>();
const current = (): SessionMarks => (marks ??= read());

function write(next: SessionMarks): void {
  marks = next;
  try {
    localStorage.setItem(PINNED_KEY, JSON.stringify(Array.from(next.pinned)));
    localStorage.setItem(ARCHIVED_KEY, JSON.stringify(Array.from(next.archived)));
    localStorage.setItem(SHOW_ARCHIVED_KEY, next.showArchived ? "1" : "0");
    localStorage.setItem(PINNED_PROJECTS_KEY, JSON.stringify(next.pinnedProjects));
    localStorage.setItem(SECTIONS_KEY, JSON.stringify(next.sections));
    localStorage.setItem(VIEW_KEY, JSON.stringify(next.view));
  } catch {
    // Storage unavailable: keep the marks for this window only.
  }
  listeners.forEach((l) => l());
}

function toggled(set: ReadonlySet<string>, key: string, on: boolean): Set<string> {
  const next = new Set(set);
  if (on) next.add(key);
  else next.delete(key);
  return next;
}

export function setPinned(path: string, on: boolean): void {
  const m = current();
  write({ ...m, pinned: toggled(m.pinned, sessionKey(path), on) });
}

export function setArchived(path: string, on: boolean): void {
  const m = current();
  const key = sessionKey(path);
  // Archiving unpins: a hidden row has no place at the top.
  write({
    ...m,
    archived: toggled(m.archived, key, on),
    pinned: on ? toggled(m.pinned, key, false) : m.pinned,
  });
}

export function setProjectPinned(path: string, on: boolean): void {
  const m = current();
  const rest = m.pinnedProjects.filter((p) => p !== path);
  write({ ...m, pinnedProjects: on ? [...rest, path] : rest });
}

/** Pure: `list` with `key` moved next to `target`, before it or after it. */
export function placed(
  list: readonly string[],
  key: string,
  target: string,
  after: boolean,
): string[] {
  if (key === target || !list.includes(key) || !list.includes(target)) return [...list];
  const rest = list.filter((k) => k !== key);
  const at = rest.indexOf(target) + (after ? 1 : 0);
  return [...rest.slice(0, at), key, ...rest.slice(at)];
}

/** Reorder a pinned session or goal: the pins keep their order. */
export function movePinned(path: string, target: string, after: boolean): void {
  const m = current();
  const order = placed([...m.pinned], sessionKey(path), sessionKey(target), after);
  write({ ...m, pinned: new Set(order) });
}

export function moveProjectPinned(path: string, target: string, after: boolean): void {
  const m = current();
  write({ ...m, pinnedProjects: placed(m.pinnedProjects, path, target, after) });
}

export function setShowArchived(on: boolean): void {
  write({ ...current(), showArchived: on });
}

/** A goal's pin, kept with the sessions' (goals have no file of their own). */
export const goalPinKey = (id: string): string => `goal:${id}`;

/** A deleted goal leaves no pin behind. */
export function forgetGoal(id: string): void {
  const m = current();
  write({ ...m, pinned: toggled(m.pinned, goalPinKey(id), false) });
}

// Preserve the user's placement and pin order when a checkpoint replaces a file.
export function moveSessionMarks(from: string, to: string): void {
  const before = sessionKey(from);
  const after = sessionKey(to);
  const m = current();
  if (
    before === after ||
    (!m.pinned.has(before) && !m.archived.has(before) && !sectionOf(m, before))
  )
    return;
  const move = (key: string) => (key === before ? after : key);
  write({
    ...m,
    pinned: new Set(Array.from(m.pinned, move)),
    archived: new Set(Array.from(m.archived, move)),
    sections: m.sections.map((section) => ({ ...section, keys: section.keys.map(move) })),
  });
}

/** A deleted session leaves no marks behind. */
export function forgetSession(path: string): void {
  const m = current();
  const key = sessionKey(path);
  write({
    ...m,
    pinned: toggled(m.pinned, key, false),
    archived: toggled(m.archived, key, false),
    sections: withoutKeys(m.sections, new Set([key])),
  });
}

/** A section name as kept: one line, trimmed, at most `SECTION_NAME_MAX` characters. */
export function cleanName(name: string): string {
  return name.replace(/\s+/g, " ").trim().slice(0, SECTION_NAME_MAX).trim();
}

function withoutKeys(sections: readonly SidebarSection[], keys: ReadonlySet<string>) {
  return sections.map((s) =>
    s.keys.some((k) => keys.has(k)) ? { ...s, keys: s.keys.filter((k) => !keys.has(k)) } : s,
  );
}

let sectionSeq = 0;
/** Make a section, optionally moving rows straight into it; returns its id ("" for an empty name). */
export function createSection(name: string, paths: readonly string[] = []): string {
  const clean = cleanName(name);
  if (!clean) return "";
  const m = current();
  const id = `sec-${Date.now().toString(36)}-${(sectionSeq++).toString(36)}`;
  write({ ...m, sections: [...m.sections, { id, name: clean, keys: [] }] });
  if (paths.length > 0) moveToSection(paths, id);
  return id;
}

export function renameSection(id: string, name: string): void {
  const clean = cleanName(name);
  const m = current();
  if (!clean || !m.sections.some((s) => s.id === id)) return;
  write({ ...m, sections: m.sections.map((s) => (s.id === id ? { ...s, name: clean } : s)) });
}

/** Delete a section: its rows go back to their projects. */
export function deleteSection(id: string): void {
  const m = current();
  if (!m.sections.some((s) => s.id === id)) return;
  write({ ...m, sections: m.sections.filter((s) => s.id !== id) });
}

/**
 * Move sessions (paths) or goals (pin keys) into a section, or out of any with
 * `null`. Moving in unpins, so the row shows where it was put.
 */
export function moveToSection(paths: readonly string[], id: string | null): void {
  const m = current();
  if (id !== null && !m.sections.some((s) => s.id === id)) return;
  const keys = new Set(paths.map(sessionKey));
  const rest = withoutKeys(m.sections, keys);
  write({
    ...m,
    pinned: id === null ? m.pinned : new Set([...m.pinned].filter((k) => !keys.has(k))),
    sections:
      id === null
        ? rest
        : rest.map((s) => (s.id === id ? { ...s, keys: [...s.keys, ...keys] } : s)),
  });
}

/** Pure: the section a session (path) or goal (pin key) was moved into, if any. */
export function sectionOf(m: SessionMarks, path: string): SidebarSection | undefined {
  const key = sessionKey(path);
  return m.sections.find((s) => s.keys.includes(key));
}

export function setSidebarLayout(patch: Partial<SidebarLayout>): void {
  const m = current();
  write({ ...m, view: { ...m.view, ...patch } });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (e: StorageEvent): void => {
    if (e.key !== null && !STORE_KEYS.includes(e.key)) return;
    marks = read();
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** The marks now, outside React (a menu's action reading a row's section). */
export const sessionMarks = (): SessionMarks => current();

export function useSessionMarks(): SessionMarks {
  return useSyncExternalStore(subscribe, current);
}

/**
 * Pure: a list in the sidebar's order: archived rows dropped (unless shown),
 * pinned rows first, each group keeping its recency order.
 */
export function arrangeByMarks<T>(
  rows: readonly T[],
  pathOf: (row: T) => string | null | undefined,
  m: SessionMarks,
): T[] {
  const keyOf = (row: T): string | null => {
    const p = pathOf(row);
    return p ? sessionKey(p) : null;
  };
  const kept = rows.filter((r) => {
    const k = keyOf(r);
    return m.showArchived || !k || !m.archived.has(k);
  });
  const pinned = kept.filter((r) => {
    const k = keyOf(r);
    return k !== null && m.pinned.has(k);
  });
  return [...pinned, ...kept.filter((r) => !pinned.includes(r))];
}
