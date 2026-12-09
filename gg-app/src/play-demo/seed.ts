// Play's demo room: the seeded channels, requests and threads (fictional; keep it that way).
import type {
  PlayChannelState,
  PlayCoderState,
  PlayCritter,
  PlayLead,
  PlayRequest,
} from "@kenkaiiii/gg-protocol";

export const ROOT = "/Users/demo/projects";
export const CHANNELS_DIR = "/Users/demo/.gg/play/channels";
export const LAUNCH_SESSION = "/demo/play/launch.jsonl";
export const STORE_SESSION = "/demo/play/store.jsonl";
const MIN = 60_000;
const ago = (m: number): string => new Date(Date.now() - m * MIN).toISOString();
export const at = (m: number): number => Date.now() - m * MIN;
export const c = (
  tint: PlayCritter["tint"],
  body: PlayCritter["body"] = "round",
  ears: PlayCritter["ears"] = "round",
  eyes: PlayCritter["eyes"] = "normal",
): PlayCritter => ({ body, ears, eyes, tint });
export const project = (name: string): string => `${ROOT}/${name}`;
/** One job's coder session in the demo: every job gets a fresh one. */
export const coderPath = (channelId: string, name: string, job: string): string =>
  `/demo/play/${channelId}-${name}-${job}.jsonl`;
/** A live coder: a job running, asking or waiting. */
export const coder = (
  channelId: string,
  name: string,
  job: string,
  title: string,
  status: PlayCoderState["status"] = "working",
  queued = 0,
): PlayCoderState => ({
  project: project(name),
  sessionPath: coderPath(channelId, name, job),
  title,
  status,
  queued,
});

/** Every job session in the demo, live or ended, and where it belongs (as `playAt` says). */
export const JOB_SESSIONS: Record<string, { channelId: string; project: string }> = {
  [coderPath("launch", "landing-page", "hero")]: {
    channelId: "launch",
    project: project("landing-page"),
  },
  [coderPath("launch", "landing-page", "pricing")]: {
    channelId: "launch",
    project: project("landing-page"),
  },
  [coderPath("store", "aurora-store", "cart")]: {
    channelId: "store",
    project: project("aurora-store"),
  },
  [coderPath("store", "aurora-store", "summary")]: {
    channelId: "store",
    project: project("aurora-store"),
  },
  [coderPath("store", "aurora-store", "e2e")]: {
    channelId: "store",
    project: project("aurora-store"),
  },
  [coderPath("store", "rusty-parser", "comments")]: {
    channelId: "store",
    project: project("rusty-parser"),
  },
  [coderPath("store", "rusty-parser", "tokenizer")]: {
    channelId: "store",
    project: project("rusty-parser"),
  },
};

/** The captains the demo's New channel hands out, in turn. */
export const DEMO_LEADS: readonly PlayLead[] = [
  { name: "Kapitein", critter: c("mint", "gem", "cat", "wide") },
  { name: "Nahodha", critter: c("olive", "tall", "horn", "close") },
  { name: "Kapena", critter: c("peri", "wide", "antenna", "big") },
];

const channel = (
  id: string,
  lead: PlayLead,
  names: string[],
  about: Record<string, string>,
  coders: PlayCoderState[],
  extra: Partial<PlayChannelState> = {},
): PlayChannelState => ({
  id,
  name: id,
  lead,
  folders: names.map(project),
  about: Object.fromEntries(Object.entries(about).map(([n, text]) => [project(n), text])),
  coders,
  watch: { ci: true, pr: true },
  projectWatch: {},
  allowSteps: [],
  createdAt: ago(600),
  dir: `${CHANNELS_DIR}/${id}`,
  status: coders.some((k) => k.status === "asking")
    ? "asking"
    : coders.some((k) => k.status === "working")
      ? "working"
      : "idle",
  reading: [],
  ...extra,
});

export function seedChannels(): PlayChannelState[] {
  return [
    channel(
      "launch",
      { name: "Capitano", critter: c("sky", "round", "cat", "big") },
      ["landing-page"],
      {
        "landing-page":
          "The marketing site for Aurora, a small online store.\nAstro pages in src/pages.",
      },
      [coder("launch", "landing-page", "pricing", "Rewrite the pricing section", "asking")],
      { leadSessionPath: LAUNCH_SESSION, createdAt: ago(60) },
    ),
    channel(
      "store",
      { name: "Taichō", critter: c("rose", "diamond", "antenna", "close") },
      ["aurora-store", "rusty-parser"],
      {
        "aurora-store":
          "Aurora's online shop: cart, checkout and orders.\nNext.js app, code in app/ and lib/.",
        "rusty-parser": "A fast Markdown parser in Rust.\nThe tokenizer is in src/lex.rs.",
      },
      [
        coder("store", "aurora-store", "summary", "Tidy the checkout summary", "working", 1),
        coder("store", "rusty-parser", "tokenizer", "Make the tokenizer faster", "asking"),
      ],
      // The parser has no PRs to watch: one project with a watcher off shows a mixed All row.
      {
        leadSessionPath: STORE_SESSION,
        projectWatch: { [project("rusty-parser")]: { ci: true, pr: false } },
      },
    ),
    // A channel with no projects yet: it offers Add projects.
    channel(
      "docs",
      { name: "Kaptan", critter: c("butter", "wide", "round", "normal") },
      [],
      {},
      [],
      {
        watch: { ci: false, pr: true },
        createdAt: ago(5),
      },
    ),
  ];
}

export function seedRequests(): PlayRequest[] {
  return [
    {
      sessionId: "live-launch-landing-page",
      channelId: "launch",
      project: project("landing-page"),
      sessionPath: coderPath("launch", "landing-page", "pricing"),
      askId: "ask-landing-push",
      questions: [
        {
          id: "push",
          question: "Push the pricing rewrite to main?",
          kind: "confirm",
          detail: "3 commits on landing-page, tests pass",
        },
      ],
    },
    {
      sessionId: "live-store-rusty-parser",
      channelId: "store",
      project: project("rusty-parser"),
      sessionPath: coderPath("store", "rusty-parser", "tokenizer"),
      askId: "ask-parser-dep",
      questions: [
        {
          id: "approve",
          question: "Allow the rusty-parser coder: installing memchr (cargo add)?",
          kind: "choice",
          detail: "cargo add memchr",
          options: [
            { label: "Reject", value: "reject" },
            { label: "This job", value: "job", hint: "Allow installs until this job ends" },
            { label: "Allow once", value: "once", recommended: true },
          ],
        },
      ],
    },
    {
      sessionId: "live-launch",
      channelId: "launch",
      project: null,
      sessionPath: LAUNCH_SESSION,
      askId: "ask-launch-folders",
      questions: [
        {
          id: "folders",
          question: "Add docs-site to #launch's projects?",
          kind: "confirm",
          detail: `${ROOT}/docs-site`,
        },
      ],
    },
  ];
}

const HERO_HTML = `<style>
  body { margin: 0; font: 15px/1.5 system-ui, sans-serif; background: #f6f4ef; color: #1d1b16; }
  .hero { display: grid; grid-template-columns: 1.1fr 1fr; gap: 32px; align-items: center; padding: 48px; }
  h1 { font-size: 40px; line-height: 1.05; margin: 0 0 12px; letter-spacing: -0.02em; }
  p { margin: 0 0 20px; color: #5b574c; }
  .cta { display: inline-block; padding: 12px 20px; border-radius: 999px; background: #e76f51; color: #fff; font-weight: 600; }
  .art { aspect-ratio: 4 / 3; border-radius: 20px; background: linear-gradient(135deg, #a8dadc, #457b9d); }
</style>
<section class="hero">
  <div>
    <h1>Ship the landing page this week</h1>
    <p>Pricing that reads in ten seconds, and a hero that says what it does.</p>
    <span class="cta">Start free</span>
  </div>
  <div class="art"></div>
</section>`;

// Sample figures for the demo's charts and tables (fictional, like everything here).
const SIGNUPS_REPLY = [
  "Signups by day, last week (sample figures):",
  "",
  "```chart",
  "type: area",
  "title: Signups last week",
  "day,Organic,Paid",
  "2026-11-23,42,18",
  "2026-11-24,51,22",
  "2026-11-25,47,30",
  "2026-11-26,63,28",
  "2026-11-27,70,35",
  "2026-11-28,58,41",
  "2026-11-29,66,38",
  "```",
  "",
  "Where they came from:",
  "",
  "```pie",
  "source,Signups",
  "Search,180",
  "Social,96",
  "Newsletter,64",
  "Referral,40",
  "```",
  "",
  "The tiers, side by side:",
  "",
  "| Feature | Free | Pro | Team |",
  "| --- | --- | --- | --- |",
  "| Projects | ✓ | ✓ | ✓ |",
  "| Custom domain | — | ✓ | ✓ |",
  "| Priority support | — | ✓ | ✓ |",
  "| Shared billing | — | — | ✓ |",
  "",
  "@landing-page is on the pricing copy now.",
].join("\n");

const TOKENIZER_REPLY = [
  "About $\\frac{412}{104} \\approx 4\\times$ on `big.rs`, with output unchanged:",
  "",
  "```chart",
  "type: bar",
  "title: Tokenizer time on big.rs",
  "unit: ms",
  "horizontal: true",
  "version,Time",
  "Before,412",
  "Byte scan,178",
  "With memchr,104",
  "```",
  "",
  "Time per run across the last commits:",
  "",
  "```line",
  "title: Tokenizer by commit",
  "unit: ms",
  "commit,big.rs,small.rs",
  "a1f3,412,38",
  "b77c,390,36",
  "c0de,251,24",
  "d4e1,178,17",
  "e9a2,104,11",
  "```",
  "",
  "Throughput is bytes over time:",
  "",
  "$$",
  "\\text{throughput} = \\frac{2.1\\,\\text{MB}}{104\\,\\text{ms}} \\approx 20\\,\\text{MB/s}",
  "$$",
  "",
  "@rusty-parser is waiting on your OK for memchr; @aurora-store is still on the summary.",
].join("\n");

const SUMMARY_REPLY = [
  "Fees now sit under one line, and the duplicate total is gone:",
  "",
  "```tsx src/checkout/Summary.tsx",
  "export function Fees({ fees }: { fees: Fee[] }) {",
  "  const total = fees.reduce((sum, fee) => sum + fee.amount, 0);",
  "  return (",
  '    <details className="fees">',
  "      <summary>Fees {formatMoney(total)}</summary>",
  "      {fees.map((fee) => (",
  "        <Row key={fee.id} label={fee.label} amount={fee.amount} />",
  "      ))}",
  "    </details>",
  "  );",
  "}",
  "```",
  "",
  "| Check | Result |",
  "| --- | --- |",
  "| `pnpm test summary` | 14 passed |",
  "| Visual diff | 1 change, the fee group |",
  "",
  "Done, @Taichō.",
].join("\n");

export type Entry = Record<string, unknown> & { role: "user" | "assistant"; text: string };
export const u = (text: string, m: number, extra: Record<string, unknown> = {}): Entry => ({
  role: "user",
  text,
  at: at(m),
  ...extra,
});
export const a = (text: string, m: number): Entry => ({ role: "assistant", text, at: at(m) });
/** A job (with its short title) or a notice (no title) delivered into a thread. */
export const jobFrom = (from: string, title?: string): Record<string, unknown> => ({
  play: { kind: "message", from, ...(title ? { title } : {}) },
});
/** A coder's reply on the captain's side, with the job session its Open work link opens. */
export const replyFrom = (
  from: string,
  channelId: string,
  job: string,
): Record<string, unknown> => ({
  play: {
    kind: "reply",
    from,
    project: project(from),
    sessionPath: coderPath(channelId, from, job),
  },
});

export function seedHistory(): Record<string, Entry[]> {
  return {
    [LAUNCH_SESSION]: [
      u("Launch is Friday. The landing page needs a hero mockup and a new pricing section.", 50),
      a(
        "Two jobs for landing-page's coder, one after the other: the hero mockup first, then the pricing rewrite. I'll tell you as each lands.",
        49,
      ),
      u(
        "Reply from landing-page:\n\nHero mockup's done: two columns, headline and CTA left, art right.",
        30,
        replyFrom("landing-page", "launch", "hero"),
      ),
      a("The hero, for a look:\n\n```html\n" + HERO_HTML + "\n```\n\nPricing starts next.", 29),
      u("How did signups go last week, and how do the tiers compare?", 20),
      a(SIGNUPS_REPLY, 19),
    ],
    [STORE_SESSION]: [
      u(
        "Reply from rusty-parser:\n\nNested block comments parse now: a depth counter, and 6 new cases in `comments.rs`. Tests pass.",
        1480,
        replyFrom("rusty-parser", "store", "comments"),
      ),
      u("The checkout summary is cluttered, and the tokenizer is slow. Sort both.", 40),
      a(
        "Two jobs out:\n\n- **aurora-store**: tidy the checkout summary\n- **rusty-parser**: speed up the tokenizer\n\nCheckout e2e tests wait behind the summary job, since they share aurora-store.",
        39,
      ),
      a(
        "Where things stand:\n\n| Project | Job | Status |\n| --- | --- | --- |\n| aurora-store | Checkout summary | Working |\n| aurora-store | Checkout e2e tests | Waiting |\n| rusty-parser | Tokenizer | Waiting on your OK to add memchr |",
        11,
      ),
      u("How much faster is the tokenizer?", 8),
      a(TOKENIZER_REPLY, 7),
    ],
    [coderPath("store", "aurora-store", "cart")]: [
      u(
        "Add tests for the cart: add, remove, quantity limits.",
        300,
        jobFrom("Taichō", "Add cart tests"),
      ),
      a("Added `cart.test.ts` with 9 cases, including the 99-item cap. All pass.", 291),
    ],
    [coderPath("store", "aurora-store", "summary")]: [
      u(
        "Tidy the checkout summary in `src/checkout/Summary.tsx`: group fees under one line, drop the duplicate total, keep the layout otherwise.",
        4,
        jobFrom("Taichō", "Tidy the checkout summary"),
      ),
      a(SUMMARY_REPLY, 2),
    ],
    [coderPath("launch", "landing-page", "hero")]: [
      u(
        "Mock up a hero section for the landing page: headline, one line, a CTA, art on the right.",
        35,
        jobFrom("Capitano", "Mock up the hero"),
      ),
      a("Here's the hero, as plain HTML to try:\n\n```html\n" + HERO_HTML + "\n```", 30),
    ],
    [coderPath("launch", "landing-page", "pricing")]: [
      u(
        "Rewrite the pricing section on the landing page: three tiers, one plain sentence each, no jargon.",
        22,
        jobFrom("Capitano", "Rewrite the pricing section"),
      ),
      a(
        "Rewritten in `src/sections/Pricing.astro`:\n\n- **Free**: everything you need to try it.\n- **Pro**: for one person shipping every week.\n- **Team**: shared projects and one bill.\n\nCommitted in 3 commits. Pushing to main needs your OK.",
        9,
      ),
    ],
    [coderPath("store", "rusty-parser", "comments")]: [
      u(
        "Nested block comments break the parser. Fix it.",
        1500,
        jobFrom("Taichō", "Fix nested block comments"),
      ),
      a("Comments now nest with a depth counter. Added 6 cases to `comments.rs`.", 1490),
    ],
    [coderPath("store", "rusty-parser", "tokenizer")]: [
      u(
        "The tokenizer is slow on large files. Make it faster without changing output.",
        70,
        jobFrom("Taichō", "Make the tokenizer faster"),
      ),
      a(
        "Benchmarked on `fixtures/big.rs` (2.1 MB):\n\n| Version | Time | Output |\n| --- | --- | --- |\n| Before | 412 ms | baseline |\n| Byte scan | 178 ms | identical |\n| + memchr | 104 ms | identical |\n\nThe byte scan is in. Adding memchr is waiting on your approval.",
        12,
      ),
    ],
  };
}
