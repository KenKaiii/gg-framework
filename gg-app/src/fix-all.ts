// Fix all's words and checks: the badge line, the phase names, and the wire check on the
// sidecar's state. Pure, so the badge and panel stay thin.
import type {
  FixAllFinding,
  FixAllGroup,
  FixAllPhase,
  FixAllPreview,
  FixAllState,
  FixAllStatus,
  FixAllStep,
} from "./agent";

export const PHASE_NAMES: Readonly<Record<FixAllPhase, string>> = {
  clear: "Clear out",
  safety: "Safety net",
  correct: "Correctness",
  consolidate: "Consolidate",
  restructure: "Restructure",
};
export const PHASES = Object.keys(PHASE_NAMES) as FixAllPhase[];

/** The sidecar's reason while a pause takes effect (fix-all-runner's PAUSING). */
export const PAUSING = "Pausing…";

const STEP_WORDS: Readonly<Record<FixAllStep, string | null>> = {
  fixing: null,
  checking: "Checking…",
  retrying: "Retrying…",
  committing: "Committing…",
  "rolling-back": "Undoing…",
  picking: "Picking next…",
};

export interface FixAllBadge {
  readonly status: FixAllStatus;
  /** `14/41`, or the summary once it's over. */
  readonly text: string;
  /** 0–1, for the bar; null once it's over. */
  readonly progress: number | null;
  /** Between steps or when it waits: a word on what it's doing. */
  readonly word: string | null;
  readonly setAside: number;
  /** Tooltip: the phase, and the reason it waits. */
  readonly title: string;
  readonly finished: boolean;
  readonly tone: "busy" | "waiting" | "done";
}

/** "39 fixed · 2 set aside · 1 needs you". */
export function fixAllSummary(s: FixAllState): string {
  return [
    `${s.done.length} fixed`,
    s.setAside.length ? `${s.setAside.length} set aside` : null,
    s.needsYou.length ? `${s.needsYou.length} need${s.needsYou.length === 1 ? "s" : ""} you` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** What the activity bar shows for a run, or null when there's none. */
export function fixAllBadge(s: FixAllState | null): FixAllBadge | null {
  if (!s || s.status === "idle") return null;
  const phase = s.phase ? PHASE_NAMES[s.phase] : null;
  const finishedCount = s.done.length + s.setAside.length;
  const progress = s.total > 0 ? Math.min(1, finishedCount / s.total) : 0;
  // Before the branch exists there's no count yet, only what it's doing.
  const started = s.branch !== null;
  const base = {
    status: s.status,
    text: started ? `${finishedCount}/${s.total}` : "",
    progress: started ? progress : null,
    setAside: s.setAside.length,
    finished: false,
  };
  const title = [phase && `Phase: ${phase}`, s.reason].filter(Boolean).join("\n") || "Fix all";
  switch (s.status) {
    case "running": {
      // Before the branch exists the run is checking the untouched project.
      const word = s.branch === null ? "Running checks…" : s.step ? STEP_WORDS[s.step] : null;
      return {
        ...base,
        word: s.reason === PAUSING ? "Pausing…" : word,
        title,
        tone: "busy",
      };
    }
    case "paused":
      return { ...base, word: "Paused", title, tone: "waiting" };
    case "gate":
      return { ...base, word: "Waiting for you", title, tone: "waiting" };
    case "interrupted":
      return { ...base, word: "Interrupted", title, tone: "waiting" };
    case "done":
      return {
        ...base,
        text: fixAllSummary(s),
        progress: null,
        word: null,
        title: s.reason ?? "Fix all finished",
        finished: true,
        tone: "done",
      };
    case "stopped":
      return {
        ...base,
        text: s.branch === null ? "Didn't start" : `Stopped · ${fixAllSummary(s)}`,
        progress: null,
        word: null,
        title: s.reason ?? "Fix all stopped",
        finished: true,
        tone: "done",
      };
    default:
      return null;
  }
}

export type TallyInk = "rule" | "dim" | "text" | "bright" | "heat";
// Status marks occupy two cells, even in the plain-text layout calculation.
export type TallySeg = {
  readonly text: string;
  readonly ink: TallyInk;
  readonly status?: "run" | "ask";
};
const needsMark: TallySeg = { text: "  ", ink: "heat", status: "ask" };
export type TallyLine = readonly TallySeg[];

/** The live clock a box draws with: `t` (seconds) moves the sweep, null with reduced motion. */
export interface BoxClock {
  readonly t: number | null;
  /** "42s" since an ISO time. */
  readonly elapsed: (since: string) => string;
}

const TALLY_W = 50;
const INNER = TALLY_W - 2;

const boxRow = (parts: TallySeg[]): TallyLine => {
  const used = parts.reduce((n, s) => n + s.text.length, 0);
  return [
    { text: "│", ink: "rule" },
    ...parts,
    { text: " ".repeat(Math.max(0, INNER - used)), ink: "text" },
    { text: "│", ink: "rule" },
  ];
};

const BOX_TITLE = " Fix all ";
const boxTop: TallyLine = [
  { text: "┌─", ink: "rule" },
  { text: BOX_TITLE, ink: "bright" },
  { text: "─".repeat(TALLY_W - 3 - BOX_TITLE.length) + "┐", ink: "rule" },
];

const fit = (text: string, room: number): string =>
  text.length > room ? `${text.slice(0, room - 1)}…` : text;

/**
 * The working line: the turning mark, what it's doing, and how long it's been at it, right-aligned
 * the way the counts are.
 */
function liveRow(label: string, elapsed: string): TallyLine {
  const room = INNER - 6 - 2 - elapsed.length - 2;
  const text = fit(label, room);
  return boxRow([
    { text: "  ", ink: "text" },
    { text: "  ", ink: "heat", status: "run" },
    { text: `  ${text}`, ink: "text" },
    { text: " ".repeat(Math.max(1, INNER - 6 - text.length - elapsed.length - 2)), ink: "text" },
    { text: elapsed, ink: "dim" },
  ]);
}

const SWEEP_TAIL = 8;
const SWEEP_CELLS_PER_S = 22;

/**
 * An indeterminate wire for a wait with no count yet: a lit run travels along it, warm at its head
 * and cooling behind, like fresh ink. Still (part-lit) with reduced motion.
 */
export function sweepCells(width: number, t: number | null): TallySeg[] {
  const span = width + SWEEP_TAIL;
  const head = t === null ? Math.round(width * 0.45) : Math.floor((t * SWEEP_CELLS_PER_S) % span);
  const inkAt = (x: number): TallyInk => {
    const d = head - x;
    if (d === 0) return "heat";
    if (d > 0 && d <= 3) return "bright";
    if (d > 3 && d <= SWEEP_TAIL) return "text";
    return "rule";
  };
  const segs: TallySeg[] = [];
  for (let x = 0; x < width; x++) {
    const ink = inkAt(x);
    const ch = ink === "rule" ? "─" : "━";
    const last = segs[segs.length - 1];
    if (last && last.ink === ink) segs[segs.length - 1] = { text: last.text + ch, ink };
    else segs.push({ text: ch, ink });
  }
  return segs;
}

/** A bottom rule carrying a word at the left and a dim one (the branch) at the right. */
function boxBottom(left: string | null, right: string | null): TallyLine {
  const l = left ? ` ${left} ` : "";
  // The right word gives way: at least one rule cell stays between the two.
  const r = right ? ` ${fit(right, Math.max(1, TALLY_W - 7 - l.length))} ` : "";
  const fill = Math.max(1, TALLY_W - 4 - l.length - r.length);
  return [
    { text: "└─", ink: "rule" },
    { text: l, ink: "bright" },
    { text: "─".repeat(fill), ink: "rule" },
    { text: r, ink: "dim" },
    { text: "─┘", ink: "rule" },
  ];
}

/** What a run is doing, in the box's lower-case words. */
function runWord(s: FixAllState): string {
  switch (s.status) {
    case "running":
      if (s.branch === null) return "running your checks";
      if (s.reason === PAUSING) return "pausing";
      return s.step ? (STEP_WORDS[s.step]?.replace("…", "").toLowerCase() ?? "fixing") : "fixing";
    case "paused":
      return "paused";
    case "gate":
      return "restructuring is next";
    case "interrupted":
      return "interrupted";
    case "done":
      return "finished";
    case "stopped":
      return s.branch === null ? "didn't start" : "stopped";
    default:
      return "";
  }
}

/** One row under "needs a look": a fix set aside (×) or kept while the map still flags it (✓). */
export interface FixAllLookRow {
  readonly key: string;
  readonly mark: "×" | "✓";
  /** Its title, with its file when the title doesn't name it. */
  readonly title: string;
  /** Why, in full. */
  readonly reason: string;
  readonly open: boolean;
  /** Box rows: the title, then the reason fitted to one line or, open, to two. */
  readonly lines: readonly TallyLine[];
}

export interface FixAllLook {
  /** The `├─ needs a look ─┤` divider and a blank row. */
  readonly head: readonly TallyLine[];
  /** Newest first. */
  readonly rows: readonly FixAllLookRow[];
  /** The row that shows the rest, while some are hidden: a blank line, so it's a full-size target. */
  readonly more: { readonly count: number; readonly lines: readonly TallyLine[] } | null;
}

/** Fix all's box in three parts, so the middle one can hold buttons; every line is `TALLY_W` cells. */
export interface FixAllBoxParts {
  readonly head: TallyLine[];
  readonly look: FixAllLook | null;
  readonly foot: TallyLine[];
}

/** Which look rows are unfolded, and whether all of them show. */
export interface FixAllLookView {
  readonly open?: ReadonlySet<string>;
  readonly all?: boolean;
}

/** Lines an open row's reason may take; longer ones end in "…" (screen readers get all of it). */
const LOOK_OPEN_LINES = 2;
/** Look rows shown before "show all". */
export const LOOK_SHOWN = 4;
const LOOK_ROOM = INNER - 7;

/** Words in lines of at most `room` cells; a word longer than a line is cut at the edge. */
function wrapWords(text: string, room: number): string[] {
  const lines: string[] = [];
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const last = lines[lines.length - 1];
    if (last !== undefined && last.length + 1 + word.length <= room) {
      lines[lines.length - 1] = `${last} ${word}`;
    } else {
      for (let i = 0; i < Math.max(1, word.length); i += room) lines.push(word.slice(i, i + room));
    }
  }
  return lines;
}

/** `fit`, but cut at a word break when there's one in the second half, so a reason never ends mid-word. */
function fitWords(text: string, room: number): string {
  if (text.length <= room) return text;
  const cut = text.slice(0, room - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > room / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:.-]+$/, "")}…`;
}

/** A group's title, with where it is when the title doesn't say: six "Fix for keyboard…" tell apart. */
function lookTitle(g: FixAllGroup): string {
  const first = g.findings[0];
  if (!first) return g.title;
  const where = findingWhere({ ...first, files: [...new Set(g.findings.flatMap((f) => f.files))] });
  return g.title.includes(where.replace(/ \+\d+$/, "")) ? g.title : `${g.title} · ${where}`;
}

function lookRow(
  key: string,
  mark: "×" | "✓",
  group: FixAllGroup,
  why: string,
  open: boolean,
): FixAllLookRow {
  const title = lookTitle(group);
  const reason = splitFixAllReason(why).text.replace(/`/g, "") || "No reason given.";
  const kept = mark === "✓";
  const wrapped = wrapWords(reason, LOOK_ROOM);
  const said = !open
    ? [fitWords(reason, LOOK_ROOM)]
    : wrapped.length <= LOOK_OPEN_LINES
      ? wrapped
      : [
          ...wrapped.slice(0, LOOK_OPEN_LINES - 1),
          // The next word didn't fit on this line, so this always cuts and ends in "…".
          fitWords(wrapped.slice(LOOK_OPEN_LINES - 1).join(" "), LOOK_ROOM),
        ];
  return {
    key,
    mark,
    title,
    reason,
    open,
    lines: [
      boxRow([
        { text: `  ${mark}  `, ink: "dim" },
        { text: fit(title, LOOK_ROOM), ink: kept ? "dim" : "text" },
      ]),
      ...said.map((l) =>
        boxRow([
          { text: "     ", ink: "dim" },
          { text: l, ink: "dim" },
        ]),
      ),
    ],
  };
}

/** What needs a look: fixes set aside, then fixes kept that the map still flags, newest first. */
export function fixAllLook(s: FixAllState, view: FixAllLookView = {}): FixAllLook | null {
  const open = view.open ?? new Set<string>();
  const rows = [
    ...s.setAside
      .map((a, i) => ({
        key: `aside:${a.group.id}:${i}`,
        mark: "×" as const,
        g: a.group,
        why: a.reason,
      }))
      .reverse(),
    ...s.done
      .flatMap((d, i) =>
        d.note
          ? [{ key: `kept:${d.group.id}:${i}`, mark: "✓" as const, g: d.group, why: d.note }]
          : [],
      )
      .reverse(),
  ];
  if (rows.length === 0) return null;
  const shown = view.all ? rows : rows.slice(0, LOOK_SHOWN);
  const label = " needs a look ";
  return {
    head: [
      [
        { text: "├─", ink: "rule" },
        { text: label, ink: "dim" },
        { text: "─".repeat(TALLY_W - 3 - label.length) + "┤", ink: "rule" },
      ],
      boxRow([]),
    ],
    rows: shown.map((r) => lookRow(r.key, r.mark, r.g, r.why, open.has(r.key))),
    more:
      shown.length < rows.length
        ? {
            count: rows.length,
            lines: [
              boxRow([]),
              boxRow([
                { text: "     ", ink: "dim" },
                { text: `show all ${rows.length}`, ink: "text" },
              ]),
            ],
          }
        : null,
  };
}

/**
 * Fix all's progress, drawn as the confirm's box: the bar and count, the fix in hand and its
 * phase, fixed, set aside and left for you, then what needs a look. Every line is `TALLY_W` cells.
 */
export function fixAllProgress(
  s: FixAllState,
  clock: BoxClock,
  view: FixAllLookView = {},
): FixAllBoxParts {
  const blank = boxRow([]);
  const finished = s.done.length + s.setAside.length;
  const started = s.branch !== null;
  const working = s.status === "running";
  const rows: TallyLine[] = [boxTop, blank];
  // Before the branch exists there's no count yet: the wire sweeps instead.
  if (working && !started)
    rows.push(boxRow([{ text: "  ", ink: "text" }, ...sweepCells(INNER - 4, clock.t)]), blank);
  if (started && s.total > 0) {
    const count = `${finished}/${s.total}`;
    const barW = INNER - 2 - 2 - count.length - 2;
    const on = Math.min(barW, Math.round((finished / s.total) * barW));
    rows.push(
      boxRow([
        { text: "  ", ink: "text" },
        { text: "━".repeat(on), ink: "bright" },
        { text: "─".repeat(barW - on), ink: "rule" },
        { text: "  ", ink: "text" },
        { text: count, ink: "bright" },
      ]),
      blank,
    );
  }
  if (s.current && s.status !== "done" && s.status !== "stopped") {
    rows.push(
      boxRow([
        { text: "  ▸  ", ink: "dim" },
        { text: fit(s.current.title, INNER - 7), ink: "text" },
      ]),
      boxRow([
        { text: "     ", ink: "dim" },
        {
          text: `${PHASE_NAMES[s.current.phase].toLowerCase()} · fix ${s.index} of ${s.total}`,
          ink: "dim",
        },
      ]),
      blank,
    );
  }
  // While it works, the part in hand turns and its clock ticks, so a long check never looks stuck.
  if (working) {
    const a = s.activity ?? { label: runWord(s), since: s.updatedAt ?? "" };
    rows.push(liveRow(a.label, clock.elapsed(a.since)), blank);
  }
  const counts: [string | null, TallyInk, number, string][] = [
    ["✓", "bright", s.done.length, "fixed"],
    ["×", "dim", s.setAside.length, "set aside"],
    [null, "heat", s.needsYou.length, "left for you"],
  ];
  const shown = counts.filter(([, , n], i) => (i === 0 ? started : n > 0));
  if (shown.length > 0) {
    const w = Math.max(...shown.map(([, , n]) => String(n).length));
    for (const [mark, ink, n, label] of shown) {
      rows.push(
        boxRow([
          { text: "  ", ink },
          mark ? { text: `${mark} `, ink } : needsMark,
          { text: " ", ink },
          { text: String(n).padStart(w), ink: n ? "text" : "dim" },
          { text: ` ${label}`, ink: "dim" },
        ]),
      );
    }
    rows.push(blank);
  }
  const word = runWord(s);
  const look = fixAllLook(s, view);
  const foot: TallyLine[] = look ? [blank] : [];
  // A start that ended before its branch says so inside; otherwise the bottom rule carries the word.
  if (!started && !working) foot.push(boxRow([{ text: `  ${word}`, ink: "dim" }]), blank);
  foot.push(boxBottom(started && word ? fit(word, 24) : null, s.branch));
  return { head: rows, look, foot };
}

/** Every line of the box, top to bottom, as drawn. */
export function fixAllBoxLines(parts: FixAllBoxParts): TallyLine[] {
  const look = parts.look
    ? [
        ...parts.look.head,
        ...parts.look.rows.flatMap((r) => r.lines),
        ...(parts.look.more?.lines ?? []),
      ]
    : [];
  return [...parts.head, ...look, ...parts.foot];
}

/** A reason's sentence apart from the command output after it (a failing check's last lines). */
export function splitFixAllReason(reason: string): { text: string; output: string | null } {
  const at = reason.indexOf("\n\n");
  if (at < 0) return { text: reason.trim(), output: null };
  const output = reason
    .slice(at + 2)
    // eslint-disable-next-line no-control-regex
    .replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, "")
    .replace(/^(?:[ \t]*\n)+/, "")
    .trimEnd();
  return { text: reason.slice(0, at).trim(), output: output || null };
}

/** The same box holding one message, word-wrapped: while the map loads, or why it can't. */
export function fixAllBoxNote(text: string, working = false): TallyLine[] {
  if (working) {
    return [
      boxTop,
      boxRow([]),
      liveRow(text, ""),
      boxRow([]),
      [{ text: `└${"─".repeat(TALLY_W - 2)}┘`, ink: "rule" }],
    ];
  }
  const lines = wrapWords(text, INNER - 4);
  return [
    boxTop,
    boxRow([]),
    ...lines.map((l) => boxRow([{ text: `  ${l}`, ink: "dim" }])),
    boxRow([]),
    [{ text: `└${"─".repeat(TALLY_W - 2)}┘`, ink: "rule" }],
  ];
}

/**
 * Fix all's confirm, drawn as one of the map's boxes: a row per phase with its count and a wire
 * that fills with it, a dashed rule where the run stops to ask, the needs-you line, and the total
 * and branch in the bottom rule. Every line is exactly `TALLY_W` cells.
 */
export function fixAllTally(
  p: FixAllPreview,
  live: { readonly label: string; readonly elapsed: string } | null = null,
): TallyLine[] {
  const inner = INNER;
  const max = Math.max(1, ...PHASES.map((q) => p.phases[q]));
  const row = boxRow;
  const blank = row([]);
  const countW = Math.max(3, ...PHASES.map((q) => String(p.phases[q]).length));
  // The wire runs to the same right margin the rows start with.
  const barW = inner - 2 - (5 + 13 + countW + 2);
  const phaseRow = (q: FixAllPhase, i: number): TallyLine => {
    const n = p.phases[q];
    const on = n > 0 ? Math.max(1, Math.round((n / max) * barW)) : 0;
    return row([
      { text: `  ${i + 1}  `, ink: "dim" },
      { text: PHASE_NAMES[q].toLowerCase().padEnd(13), ink: n ? "text" : "dim" },
      { text: String(n).padStart(countW), ink: n ? "bright" : "dim" },
      { text: "  ", ink: "text" },
      { text: "━".repeat(on), ink: "bright" },
      { text: "─".repeat(barW - on), ink: "rule" },
    ]);
  };
  const gate = (label: string): TallyLine => {
    const lead = `  ┄┄ ${label} `;
    return row([{ text: lead + "┄".repeat(Math.max(0, inner - 2 - lead.length)), ink: "rule" }]);
  };
  const top = boxTop;
  const bottom = boxBottom(`${p.fixable} to fix`, p.branch);
  const needs = p.needsYou.length;
  return [
    top,
    blank,
    ...PHASES.slice(0, 4).map(phaseRow),
    gate("asks you first"),
    phaseRow("restructure", 4),
    blank,
    ...(needs
      ? [
          row([
            { text: "  ", ink: "dim" },
            needsMark,
            { text: ` ${needs} left for you`, ink: "dim" },
          ]),
          blank,
        ]
      : []),
    // After Start, what it's doing before the first fix, turning and timed.
    ...(live ? [liveRow(live.label, live.elapsed), blank] : []),
    bottom,
  ];
}

/** Where a finding is, so look-alike findings (one per feature) tell apart: its first file. */
export function findingWhere(f: FixAllFinding): string {
  const first = f.files[0];
  if (!first) return f.subject;
  const name = first.slice(first.replace(/\/+$/, "").lastIndexOf("/") + 1) || first;
  return f.files.length > 1 ? `${name} +${f.files.length - 1}` : name;
}

export interface NeedsYouRow {
  readonly key: string;
  readonly label: string;
  /** The file for one finding, `×7` for several alike. */
  readonly meta: string;
  readonly files: readonly string[];
}

/** Findings with the same label folded into one row, first-seen order. */
export function needsYouRows(findings: readonly FixAllFinding[]): NeedsYouRow[] {
  const byLabel = new Map<string, FixAllFinding[]>();
  for (const f of findings) byLabel.set(f.label, [...(byLabel.get(f.label) ?? []), f]);
  return [...byLabel.values()].map((fs) => ({
    key: fs[0].actionId,
    label: fs[0].label,
    meta: fs.length === 1 ? findingWhere(fs[0]) : `×${fs.length}`,
    files: [...new Set(fs.flatMap((f) => f.files))],
  }));
}

/** The run's own work, or a waiting state the user acts on. */

export const fixAllLive = (s: FixAllState | null): boolean =>
  !!s &&
  (s.status === "running" ||
    s.status === "paused" ||
    s.status === "gate" ||
    s.status === "interrupted");

// ── The wire boundary ──

const MAX_LIST = 2000;
const str = (v: unknown, max = 20_000): v is string => typeof v === "string" && v.length <= max;
const strOrNull = (v: unknown, max?: number): v is string | null => v === null || str(v, max);
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
/** A sentence the sidecar may leave out (older sidecars do). */
const note = (v: unknown): boolean => v === undefined || strOrNull(v, 2000);
const optPath = (v: unknown): boolean => v === undefined || strOrNull(v, 4096);
const isPhase = (v: unknown): v is FixAllPhase =>
  typeof v === "string" && (PHASES as string[]).includes(v);
const STATUSES = new Set(["idle", "running", "paused", "gate", "interrupted", "done", "stopped"]);
const STEPS = new Set(Object.keys(STEP_WORDS));
const list = <T>(v: unknown, ok: (x: unknown) => x is T, max = MAX_LIST): v is T[] =>
  Array.isArray(v) && v.length <= max && v.every(ok);
const strs = (v: unknown): v is string[] => list(v, (x): x is string => str(x, 2000));

function isFinding(v: unknown): v is FixAllFinding {
  if (typeof v !== "object" || v === null) return false;
  const f = v as Record<string, unknown>;
  return (
    str(f.featureId, 1000) &&
    str(f.actionId, 1000) &&
    str(f.kind, 40) &&
    str(f.label, 500) &&
    str(f.subject, 500) &&
    strs(f.files)
  );
}

function isGroup(v: unknown): v is FixAllGroup {
  if (typeof v !== "object" || v === null) return false;
  const g = v as Record<string, unknown>;
  return (
    str(g.id, 1000) && isPhase(g.phase) && str(g.title, 1000) && list(g.findings, isFinding, 50)
  );
}

const isDone = (v: unknown): boolean =>
  typeof v === "object" &&
  v !== null &&
  isGroup((v as { group?: unknown }).group) &&
  str((v as { commit?: unknown }).commit, 64) &&
  note((v as { note?: unknown }).note);
const isAside = (v: unknown): boolean =>
  typeof v === "object" &&
  v !== null &&
  isGroup((v as { group?: unknown }).group) &&
  str((v as { reason?: unknown }).reason, 2000);

function isActivity(v: unknown): boolean {
  if (v === undefined || v === null) return true;
  if (typeof v !== "object") return false;
  const a = v as Record<string, unknown>;
  return str(a.label, 500) && str(a.since, 64);
}

function isPreview(v: unknown): boolean {
  if (v === null) return true;
  if (typeof v !== "object") return false;
  const p = v as Record<string, unknown>;
  const phases = p.phases as Record<string, unknown> | null;
  return (
    num(p.fixable) &&
    typeof phases === "object" &&
    phases !== null &&
    PHASES.every((k) => num(phases[k])) &&
    list(p.needsYou, isFinding) &&
    str(p.branch, 300) &&
    note(p.unchecked)
  );
}

/** The sidecar's state, checked; null when it isn't one. */
export function parseFixAllState(v: unknown): FixAllState | null {
  if (typeof v !== "object" || v === null) return null;
  const s = v as Record<string, unknown>;
  const ok =
    typeof s.status === "string" &&
    STATUSES.has(s.status) &&
    (s.step === null || (typeof s.step === "string" && STEPS.has(s.step))) &&
    strOrNull(s.reason) &&
    strOrNull(s.branch, 300) &&
    optPath(s.worktree) &&
    optPath(s.sessionPath) &&
    (s.phase === null || isPhase(s.phase)) &&
    num(s.index) &&
    num(s.total) &&
    (s.current === null || isGroup(s.current)) &&
    list(s.done, isDone as (x: unknown) => x is unknown) &&
    list(s.setAside, isAside as (x: unknown) => x is unknown) &&
    list(s.needsYou, isFinding) &&
    list(s.next, isGroup, 50) &&
    strs(s.discard) &&
    strOrNull(s.startedAt, 64) &&
    strOrNull(s.updatedAt, 64) &&
    isActivity(s.activity) &&
    isPreview(s.preview) &&
    note(s.unchecked);
  return ok ? (s as unknown as FixAllState) : null;
}
