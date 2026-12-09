// The built-in project health checklist: one definition list shared by the
// `checklist` tool, the run prompt (`checklist-prompt.ts`) and the app's
// Checklist screen, so the three can never drift apart.
import type { ChecklistGroup } from "@kenkaiiii/gg-protocol";
export type { ChecklistGroup };

/** Days after which a recorded check comes back as due. */
export const CHECKLIST_STALE_DAYS = 30;

/** The record lives at the project root (not under `.gg/`, which many projects ignore). */
export const CHECKLIST_FILE = ".gg-checklist.json";

export const CHECKLIST_GROUPS = [
  "Foundations",
  "Source control",
  "Code quality",
  "Design & UX",
  "Safety",
  "Performance",
  "Shipping",
  "Handover",
] as const satisfies readonly ChecklistGroup[];

// Fails to compile, naming the value, if the protocol gains one this list lacks.
type MissingChecklistGroup = Exclude<ChecklistGroup, (typeof CHECKLIST_GROUPS)[number]>;
const _allChecklistGroups: [MissingChecklistGroup] extends [never] ? true : MissingChecklistGroup =
  true;

export interface ChecklistItem {
  readonly id: string;
  readonly group: ChecklistGroup;
  readonly title: string;
  /** A short, first-person purpose hint shown as the item's tooltip. */
  readonly description: string;
  /** What the agent should inspect, written as instructions. */
  readonly check: string;
  /** Bundled skill to load before checking, when one fits. */
  readonly skill?: string;
  /** Built-in setup command that fixes most gaps, when one exists. */
  readonly setupCommand?: string;
  /** Detailed review lenses for items no bundled skill covers; rendered into the run prompt only. */
  readonly guide?: readonly string[];
}

/** In recommended run order. */
export const CHECKLIST_ITEMS = [
  {
    id: "agent-setup",
    group: "Foundations",
    title: "Agent setup",
    description:
      "I start here so the agent knows the project. /init can create or update project instructions.",
    check:
      "A context file (CLAUDE.md, or an existing AGENTS.md) exists, its commands and architecture notes match the code today, and the project has the skills its recurring work needs.",
    setupCommand: "init",
  },
  {
    id: "knowledge",
    group: "Foundations",
    title: "Project knowledge",
    description:
      "I use this so the agent builds things the way this project does. /knowledge writes and updates it.",
    check:
      "`.gg/knowledge/index.md` exists, lists one entry per area and repeating kind of work with when and covers lines, and its commit stamp is recent enough that the entries match the code today.",
    setupCommand: "knowledge",
  },
  {
    id: "docs",
    group: "Foundations",
    title: "README & setup docs",
    description: "I check this so someone new can get the project running without asking me.",
    check:
      "The README says what the project is and how to install, run and test it; an example env file lists required settings; a licence file exists.",
  },
  {
    id: "naming",
    group: "Foundations",
    title: "Shared vocabulary",
    description: "I use this to keep names consistent and big decisions written down.",
    check:
      "Each domain concept has one name across code and docs, a glossary (CONTEXT.md or similar) exists for non-trivial domains, and hard-to-reverse decisions are recorded (ADRs).",
  },
  {
    id: "git-github",
    group: "Source control",
    title: "Git & GitHub",
    description: "I use this to check the repo setup, ignore rules and protection for main.",
    check:
      "The project is a Git repo with a GitHub remote, .gitignore covers build output and local files, the main branch is protected (ruleset or branch protection, via `gh` when available), and no large binaries are committed.",
    guide: [
      "**Repo and remote.** Not a Git repo: stop and point to the app's Initialize Git button, or `git init` plus a remote. A remote on another host is not a finding; check that host's branch protection instead and say what you could not check.",
      "**Protection.** Read it with `gh api repos/{owner}/{repo}/rulesets` and the default branch's protection. The default branch should refuse deletion and force pushes. Required pull requests are optional; don't flag a solo project for lacking them.",
      '**Fixing protection.** Create a ruleset with `gh api -X POST repos/{owner}/{repo}/rulesets`: `enforcement: active`, `conditions.ref_name.include: ["~DEFAULT_BRANCH"]`, rules `deletion` and `non_fast_forward`. If GitHub refuses (no admin rights, or a private repo on a free plan), say so in one line and leave the finding open; don\'t retry or work around it.',
    ],
  },
  {
    id: "secrets",
    group: "Source control",
    title: "Secrets kept out",
    description: "I check this for keys and passwords that slipped into the code or Git history.",
    check:
      "No API keys, tokens, passwords or private keys in tracked files or Git history; env files are ignored; secrets are read from the environment or a secret store.",
    skill: "bulletproof",
  },
  {
    id: "quality-tools",
    group: "Code quality",
    title: "Lint, format & type checks",
    description: "I use this to catch formatting, lint and type errors before they pile up.",
    check:
      "A linter, formatter and type checker (where the language has one) are configured, have scripts to run them, and pass when run now.",
  },
  {
    id: "tests",
    group: "Code quality",
    title: "Tests",
    description: "I use this to check that tests pass and cover the parts that really matter.",
    check:
      "A test suite exists, runs green now, and covers the critical paths with real code paths rather than mocks alone.",
  },
  {
    id: "ci",
    group: "Code quality",
    title: "CI",
    description: "I use this to check that every pull request gets built and tested automatically.",
    check:
      "CI runs build, lint and tests on every pull request and push to main, and the workflows are hardened (pinned actions, least-privilege permissions, no untrusted input in run steps).",
    guide: [
      "**What CI runs.** Take the stack and commands from the manifests and lockfile on disk, never from assumption or a starter template. CI should run the build, lint and test scripts that exist, on pull requests and on pushes to the default branch (detect it; it may not be `main`). If the project has nothing to build, lint or test, record `not-applicable` instead of flagging missing CI.",
      "**Permissions.** A top-level `permissions: contents: read`; a job that needs more carries its own narrower block with the reason. Widening permissions for the whole workflow is a finding.",
      "**Untrusted input.** No `${{ github.event.* }}` values, branch names or PR titles interpolated into `run:` steps (they belong in `env`), and no `pull_request_target` workflow that checks out and runs the pull request's code.",
      "**Actions.** Third-party actions pinned to a full commit SHA with the version in a comment; GitHub's own `actions/*` on a current major. `.github/dependabot.yml` covers `github-actions` and the project's package ecosystem so pins stay fresh.",
      "**Cost and speed.** `concurrency` with `cancel-in-progress: true` on test workflows, but never on publish, deploy or release workflows, where cancelling mid-run is worse than waiting. `timeout-minutes` on every job. The package manager's dependency cache switched on. macOS and Windows runners cost a multiple of Linux, so those legs are a finding unless the project has OS-specific behaviour to test.",
      "**Other hosts.** On GitLab or another provider, apply the same rules to its config and leave already-configured providers alone.",
      "**Fixing.** With no CI at all, the fix is one workflow with one Linux job that installs, builds and tests using the project's own scripts. Look up each action's current major in its official docs before writing it. Never weaken, skip or delete a check to make CI pass, and leave anything stricter than this guide as it is.",
    ],
  },
  {
    id: "commit-gate",
    group: "Code quality",
    title: "Commit checks",
    description:
      "I use this to check that /commit runs checks and a review before saving a commit.",
    check:
      "A project /commit command exists that runs the project's checks and a review before committing.",
    setupCommand: "setup-commit",
  },
  {
    id: "code-health",
    group: "Code quality",
    title: "Code health",
    description:
      "I use this to spot dead code, repetition and files that are getting hard to work with.",
    check:
      "Look for duplicated logic, dead code, unused exports and very large files or functions that are hard to change safely.",
  },
  {
    id: "errors-logging",
    group: "Code quality",
    title: "Errors & logging",
    description:
      "I use this to catch swallowed errors, confusing messages and leftover debug logs.",
    check:
      "Errors are handled at I/O boundaries with clear user-facing messages, nothing swallows errors silently, and there are no stray debug prints in shipped code.",
  },
  {
    id: "dependencies",
    group: "Code quality",
    title: "Dependencies",
    description: "I check this for risky, unused or abandoned packages.",
    check:
      "A lockfile is committed, the package manager's audit reports no known vulnerabilities, and there are no unused or abandoned packages.",
    skill: "bulletproof",
  },
  {
    id: "design-system",
    group: "Design & UX",
    title: "Design system",
    description:
      "I use this to check that colours, spacing and components come from one shared place.",
    check:
      "Colour, type, spacing and radius tokens are defined in one place and shared components exist for repeated UI. Not applicable without a UI.",
  },
  {
    id: "styling-consistency",
    group: "Design & UX",
    title: "Consistent styling",
    description: "I use this to catch one-off styles that don't match the rest of the app.",
    check:
      "Find hard-coded colours and sizes and one-off styles where shared tokens or components already exist. Not applicable without a UI.",
  },
  {
    id: "motion-consistency",
    group: "Design & UX",
    title: "Consistent animation",
    description: "I use this to keep animations consistent and check they respect reduced motion.",
    check:
      "Animations use shared durations and easings, and reduced-motion preferences are respected. Not applicable without a UI.",
  },
  {
    id: "accessibility",
    group: "Design & UX",
    title: "Accessibility",
    description:
      "I use this to catch things that make the app hard to read or use without a mouse.",
    check:
      "Text contrast is sufficient, everything works by keyboard with visible focus, and controls and images have labels or alt text. Not applicable without a UI.",
  },
  {
    id: "ui-states",
    group: "Design & UX",
    title: "Loading, empty & error states",
    description:
      "I check what people see while loading, when there's nothing to show or when things break.",
    check:
      "Every screen handles loading, empty and error states, and layouts survive small screens and long text. Not applicable without a UI.",
  },
  {
    id: "security",
    group: "Safety",
    title: "Security audit",
    description: "I use this to look for security holes before shipping.",
    check: "Run a full security audit of the project following the skill.",
    skill: "bulletproof",
  },
  {
    id: "data-safety",
    group: "Safety",
    title: "Data safety",
    description: "I use this to check backups and catch changes that could lose someone's data.",
    check:
      "Migrations are reversible or guarded, backups exist for real data, and destructive operations are confirmed and recoverable. Not applicable without stored data.",
    skill: "durable",
  },
  {
    id: "compliance",
    group: "Safety",
    title: "Compliance",
    description: "I check this for gaps around privacy, cookies, payments and licences.",
    check:
      "Privacy policy and terms exist where users or personal data are involved, cookies and payments follow the rules, and dependency licences are compatible.",
    skill: "compliance-guard",
  },
  {
    id: "performance",
    group: "Performance",
    title: "Performance audit",
    description: "I use this to catch slow spots and things wasting memory.",
    check: "Run a full performance audit of the project following the skill.",
    skill: "lean",
  },
  {
    id: "build-release",
    group: "Shipping",
    title: "Build & release",
    description: "I use this to check that a fresh copy builds and the release steps are clear.",
    check:
      "The project builds from a clean clone with documented steps, versions are tracked, a changelog exists, and releases are documented or automated.",
  },
  {
    id: "monitoring",
    group: "Shipping",
    title: "Error reporting",
    description: "I use this to check that I'll hear about crashes and know where to look.",
    check:
      "Crashes and errors are reported somewhere the team sees them, logs can be found, and services have health checks where relevant. Not applicable for code with no running deployment.",
  },
  {
    id: "senior-review",
    group: "Handover",
    title: "Don't embarrass me",
    description:
      "I use this so an experienced developer taking over the project thinks a pro built it.",
    check:
      "Review the whole project the way an experienced developer taking it over would, find the tells of inexperienced or unreviewed AI-generated work, and rank them by how quickly that developer would notice and how much credibility each costs.",
    guide: [
      '**First five minutes.** Read what a newcomer sees first: the root listing, README, package metadata and `git log --oneline -30`. Tells: committed junk (`.DS_Store`, build output, `node_modules`, logs, `.env`, archives, stray screenshots, `*.bak`, `old/`, `copy`/`final`/`v2` files); AI leftovers in the root (planning, summary or "fixes" notes, chat dumps); a README that is still the framework template, or padded with emoji, hype and features the code doesn\'t have; placeholder metadata (`my-app`, `vite-project`, empty description, version `0.0.0`); more than one lockfile or package manager; commit messages like "fix", "update", "wip" or "asdf".',
      '**AI and prototype leftovers in code.** Comments that narrate obvious code or talk to the user ("Here we…", "Updated to fix…", "NEW:", "You can now…"); emoji in logs or comments; TODO or "implement later" stubs on live paths; placeholder or mock data shipped as real (lorem ipsum, "John Doe", fake responses, fake loading delays); commented-out blocks; stray debug prints.',
      "**One way of doing each thing.** Two libraries for one job (two HTTP clients, date libraries, UI kits or state libraries); several styling approaches mixed; languages mixed without reason (for example JS beside TS); parallel versions of a file or helper (`utils2`, `ButtonNew`, the same formatter written twice); inconsistent naming of files, folders and functions.",
      "**Structure.** God files and components that do everything; a flat or arbitrary folder layout; business logic inside UI components or route handlers. Also the opposite tell: abstraction for its own sake (factories, managers or interfaces with one implementation, unused config layers).",
      "**Silenced tools.** `any`, `as any`, `@ts-ignore`, `@ts-nocheck`, blanket lint disables, strict mode turned off, non-null assertions used to quiet errors, or the language's equivalents.",
      "**Defensive noise.** try/catch around everything that logs and carries on, fallbacks like `|| []` and optional chaining everywhere hiding real bugs, `alert()` or raw error dumps shown to users, catch blocks that swallow errors.",
      "**Stack fluency.** Fighting the framework instead of following its conventions (for example React effects for derived state, fetching without cleanup, index keys; hand-rolled routing, auth or validation the stack already provides); deprecated APIs or majors far behind; reinventing the standard library; a dependency added for a one-liner.",
      "**Hard-coded values.** localhost URLs, ports, endpoints, magic numbers, IDs and settings baked into code instead of config or environment.",
      "**Credibility killers.** Note these, but leave the full audit to their own checklist item and name it: secret keys in client code or Git (Secrets kept out), authorisation only in the frontend (Security audit), no tests or tests that assert nothing (Tests), a build, lint or type check that fails (Lint, format & type checks).",
      "**Honesty.** The README, comments and docs describe what the code really does, the setup steps work, and nothing claims features, tests or coverage that don't exist.",
      "**Judging.** Flag only what an experienced developer would broadly agree is a rookie tell, not taste; a pattern used consistently by the project's own conventions is not a finding. Agent instruction files (AGENTS.md, CLAUDE.md, `.gg/`, editor rules) are normal practice; flag them only when stale, contradictory or full of junk. In a large project, sample each area and name what you sampled under `Scope:`.",
      "**Reporting.** Order findings by how fast a reviewer would spot them and how much credibility they cost, first-five-minute tells first. For each, say what the reviewer would conclude and the fix. Briefly name what already looks professional so the user knows what to keep. Never suggest rewriting published Git history; for weak commit messages, suggest a convention going forward.",
    ],
  },
] as const satisfies readonly ChecklistItem[];

export type ChecklistId = (typeof CHECKLIST_ITEMS)[number]["id"];

export const CHECKLIST_IDS = CHECKLIST_ITEMS.map((item) => item.id) as [
  ChecklistId,
  ...ChecklistId[],
];

const ITEMS_BY_ID: ReadonlyMap<string, ChecklistItem> = new Map(
  CHECKLIST_ITEMS.map((item) => [item.id, item]),
);

export function getChecklistItem(id: string): ChecklistItem | undefined {
  return ITEMS_BY_ID.get(id);
}
