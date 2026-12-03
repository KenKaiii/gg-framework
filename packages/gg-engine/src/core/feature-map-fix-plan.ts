import type {
  FeatureMapKind,
  FeatureMapSnapshot,
  FixAllFinding,
  FixAllGroup,
  FixAllPhase,
} from "@kenkaiiii/gg-protocol";

// The order Fix all works through the Feature map's findings in, and the words it uses. Pure: the
// sidecar's runner re-plans from a fresh map after every step.

export const FIX_PHASES: readonly FixAllPhase[] = [
  "clear",
  "safety",
  "correct",
  "consolidate",
  "restructure",
];

export const FIX_PHASE_NAMES: Readonly<Record<FixAllPhase, string>> = {
  clear: "Clear out",
  safety: "Safety net",
  correct: "Correctness",
  consolidate: "Consolidate",
  restructure: "Restructure",
};

/** Every kind's phase; `needs-you` kinds never run unattended. */
export const FIX_PHASE: Readonly<Record<FeatureMapKind, FixAllPhase | "needs-you">> = {
  unused: "clear",
  untested: "safety",
  errors: "correct",
  unwired: "correct",
  race: "correct",
  bypass: "correct",
  windows: "correct",
  fragile: "correct",
  a11y: "correct",
  atrest: "correct",
  copied: "consolidate",
  twice: "consolidate",
  handrolled: "consolidate",
  spread: "consolidate",
  inline: "consolidate",
  offtheme: "consolidate",
  models: "consolidate",
  layering: "consolidate",
  coupled: "restructure",
  complex: "restructure",
  split: "restructure",
  prompt: "needs-you",
  voice: "needs-you",
  todo: "needs-you",
  lightmode: "needs-you",
  heavydep: "needs-you",
};

/** Small kinds that share a feature or files are fixed together. */
const BATCHED: ReadonlySet<FeatureMapKind> = new Set([
  "unused",
  "inline",
  "offtheme",
  "models",
  "layering",
]);
export const FIX_GROUP_MAX = 5;
const ASK_MAX = 4_000;
export const FIX_PROMPT_MAX = 16_000;
const SUBJECT_MAX = 72;
const REASON_MAX = 300;

/** A finding with what the runner needs to order and prompt it. */
export interface FixCandidate extends FixAllFinding {
  readonly weight: number;
  readonly ask: string;
  /** It sits in a shared file every feature passes through: fixed last in its phase. */
  readonly hub: boolean;
}

export interface FixGroup extends FixAllGroup {
  readonly findings: readonly FixCandidate[];
}

export interface FixPlan {
  /** In the order they run. */
  readonly groups: readonly FixGroup[];
  readonly needsYou: readonly FixAllFinding[];
}

const phaseIndex = (p: FixAllPhase): number => FIX_PHASES.indexOf(p);

/** Every finding on the map once (deduplicated by action id). */
export function collectFixFindings(snapshot: FeatureMapSnapshot): FixCandidate[] {
  if (snapshot.state !== "ready") return [];
  const hubFiles = new Set(
    snapshot.features.filter((f) => f.role === "hub").flatMap((f) => f.paths),
  );
  const seen = new Map<string, FixCandidate>();
  for (const feature of snapshot.features) {
    for (const a of feature.actions) {
      const hub = feature.role === "hub" || a.files.some((f) => hubFiles.has(f));
      const prev = seen.get(a.id);
      // Keep the copy filed under a feature over one filed under a hub.
      if (prev && !(prev.hub && !hub)) continue;
      seen.set(a.id, {
        featureId: feature.id,
        actionId: a.id,
        kind: a.kind,
        label: a.label,
        subject: a.subject,
        files: [...a.files],
        weight: a.weight,
        ask: a.ask,
        hub,
      });
    }
  }
  return [...seen.values()];
}

export const toFixFinding = (c: FixAllFinding): FixAllFinding => ({
  featureId: c.featureId,
  actionId: c.actionId,
  kind: c.kind,
  label: c.label,
  subject: c.subject,
  files: [...c.files],
});

/** The group as the app sees it: no asks or weights. */
export const toFixAllGroup = (g: FixAllGroup): FixAllGroup => ({
  id: g.id,
  phase: g.phase,
  title: g.title,
  findings: g.findings.map(toFixFinding),
});

function groupTitle(findings: readonly FixCandidate[]): string {
  const [first] = findings;
  if (!first) return "";
  return findings.length === 1 ? first.label : `${first.label} (+${findings.length - 1} more)`;
}

const sharesWith = (a: FixCandidate, group: readonly FixCandidate[]): boolean =>
  group.some((b) => b.featureId === a.featureId || b.files.some((f) => a.files.includes(f)));

/**
 * The run's queue on this map: phase by phase, worst first, shared files last, ties on id.
 * Tests for files later phases will change go first. `settled` (set aside) never comes back.
 * A finding `checked` says no check runs on is left for the user, like the needs-you kinds.
 */
export function planFixQueue(
  snapshot: FeatureMapSnapshot,
  settled: ReadonlySet<string> = new Set(),
  checked: (finding: FixAllFinding) => boolean = () => true,
): FixPlan {
  const all = collectFixFindings(snapshot);
  const unattended = (c: FixCandidate): boolean => FIX_PHASE[c.kind] !== "needs-you" && checked(c);
  const needsYou = all
    .filter((c) => !unattended(c))
    .sort((a, b) => b.weight - a.weight || a.actionId.localeCompare(b.actionId))
    .map(toFixFinding);
  const fixable = all.filter((c) => unattended(c) && !settled.has(c.actionId));
  const phaseOf = (c: FixCandidate): FixAllPhase => FIX_PHASE[c.kind] as FixAllPhase;
  const laterFiles = new Set(
    fixable.filter((c) => phaseIndex(phaseOf(c)) > phaseIndex("safety")).flatMap((c) => c.files),
  );
  const guardsLater = (c: FixCandidate): number =>
    phaseOf(c) === "safety" && c.files.some((f) => laterFiles.has(f)) ? 0 : 1;
  const sorted = [...fixable].sort(
    (a, b) =>
      phaseIndex(phaseOf(a)) - phaseIndex(phaseOf(b)) ||
      guardsLater(a) - guardsLater(b) ||
      Number(a.hub) - Number(b.hub) ||
      b.weight - a.weight ||
      a.actionId.localeCompare(b.actionId),
  );

  const taken = new Set<string>();
  const groups: FixGroup[] = [];
  for (const c of sorted) {
    if (taken.has(c.actionId)) continue;
    taken.add(c.actionId);
    const members = [c];
    if (BATCHED.has(c.kind)) {
      for (const other of sorted) {
        if (members.length >= FIX_GROUP_MAX) break;
        if (taken.has(other.actionId) || !BATCHED.has(other.kind)) continue;
        if (phaseOf(other) !== phaseOf(c) || !sharesWith(other, members)) continue;
        taken.add(other.actionId);
        members.push(other);
      }
    }
    groups.push({
      id: c.actionId,
      phase: phaseOf(c),
      title: groupTitle(members),
      findings: members,
    });
  }
  return { groups, needsYou };
}

export type FixNext =
  | { readonly kind: "fix"; readonly group: FixGroup }
  /** The next group restructures: the run waits for the go-ahead. */
  | { readonly kind: "gate"; readonly group: FixGroup }
  | { readonly kind: "done" };

export function nextFixGroup(
  snapshot: FeatureMapSnapshot,
  settled: ReadonlySet<string>,
  restructureConfirmed: boolean,
  checked?: (finding: FixAllFinding) => boolean,
): FixNext {
  const group = planFixQueue(snapshot, settled, checked).groups[0];
  if (!group) return { kind: "done" };
  if (group.phase === "restructure" && !restructureConfirmed) return { kind: "gate", group };
  return { kind: "fix", group };
}

/** How many steps a run may take before it ends regardless: three per finding it started with. */
export const fixStepCap = (startCount: number): number => Math.max(3, startCount * 3);

/** Findings per phase, for the confirm dialog. */
export function fixPhaseCounts(plan: FixPlan): Record<FixAllPhase, number> {
  const counts = { clear: 0, safety: 0, correct: 0, consolidate: 0, restructure: 0 };
  for (const g of plan.groups) counts[g.phase] += g.findings.length;
  return counts;
}

const cap = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

const RULES = [
  "Rules for this step:",
  "- Change only what the request above needs. Leave unrelated code, formatting and files alone.",
  "- Don't commit, don't create or switch branches, and don't push: the app checks your work and commits it.",
  "- Nobody is watching this run. Don't ask questions or write a plan; where a request says to propose or show something first, put it in your reply and go ahead.",
  "- If it needs a decision only the user can make, or is much bigger than described, change nothing and reply with one line: `SET_ASIDE: <the reason, in one short sentence of plain words>`.",
  "- Run the project's checks before you finish; the app runs them again afterwards.",
].join("\n");

/** The one prompt a fresh session gets for a group: every ask, then the rules. */
export function fixGroupPrompt(group: FixGroup): string {
  const asks = group.findings.map((f, i) =>
    group.findings.length === 1
      ? cap(f.ask, ASK_MAX)
      : `${i + 1}. ${f.label} (${f.subject})\n${cap(f.ask, ASK_MAX)}`,
  );
  const head =
    group.findings.length === 1
      ? "Fix this finding from the Feature map:"
      : `Fix these ${group.findings.length} findings from the Feature map together:`;
  const body = cap(`${head}\n\n${asks.join("\n\n")}`, FIX_PROMPT_MAX - RULES.length - 2);
  return `${body}\n\n${RULES}`;
}

/** The second (last) try after the project's checks failed. */
export function fixRetryPrompt(command: string, outputTail: string): string {
  return [
    `The project's checks failed after your change: \`${command}\` reported:`,
    "",
    "```",
    cap(outputTail, 8_000),
    "```",
    "",
    "Fix the cause, keeping the change to what was asked. The same rules apply.",
  ].join("\n");
}

/** The reason in a `SET_ASIDE: …` line of the agent's reply, or null when it has none. */
export function parseSetAside(reply: string): string | null {
  const m = /^[ \t>*_`]*SET_ASIDE:[ \t]*(.*)$/m.exec(reply);
  if (!m) return null;
  const reason = (m[1] ?? "").replace(/[`*_ \t]+$/, "").trim();
  const text = reason || "The agent set it aside without saying why.";
  if (text.length <= REASON_MAX) return text;
  // At a word break, so a long reason never ends mid-word.
  const cut = text.slice(0, REASON_MAX - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > REASON_MAX / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:.-]+$/, "")}…`;
}

/** The commit for a group that passed: a one-line subject (≤72), then what it fixed. */
export function fixCommitMessage(group: FixGroup | FixAllGroup): string {
  const subject = cap(
    group.title.replace(/\s+/g, " ").trim() || "Fix a Feature map finding",
    SUBJECT_MAX,
  );
  const lines = group.findings.map((f) => `- ${f.label.replace(/\s+/g, " ")} (${f.kind})`);
  return `${subject}\n\nFix all, ${FIX_PHASE_NAMES[group.phase].toLowerCase()}:\n${lines.join("\n")}\n`;
}
