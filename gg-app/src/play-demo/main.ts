/**
 * DEV-ONLY demo room for Play: the real app booted on a fake backend with a
 * seeded channels, so Play can be tuned by eye without running agents. Nothing
 * reaches the sidecar or ~/.gg.
 *
 * Open it from Play's sidebar in a dev build ("Open the demo room"), or at
 * http://localhost:1420/play-demo.html in a browser. The "Demo" tab on the
 * right edge plays live moments and leads back to the app.
 */
import type {
  PlayChannelState,
  PlayChannelUpdateInput,
  PlayMemory,
  PlayState,
  PlayWatch,
} from "@kenkaiiii/gg-protocol";
import { applyWatch } from "../play-watch";

const daysAgo = (n: number): string => new Date(Date.now() - n * 86_400_000).toISOString();
// One memory for every channel: the demo is about how the panel reads.
const demoMemory: { channel: PlayMemory[]; shared: PlayMemory[] } = {
  channel: [
    {
      id: "m1",
      text: "Never push straight to main; open a PR",
      kind: "rule",
      createdAt: daysAgo(60),
      confirmedAt: daysAgo(60),
    },
    {
      id: "m2",
      text: "Keep job replies to one line unless something failed",
      kind: "preference",
      createdAt: daysAgo(12),
      confirmedAt: daysAgo(12),
    },
    {
      id: "m3",
      text: "Checkout moved to Stripe Elements in November",
      kind: "decision",
      createdAt: daysAgo(41),
      confirmedAt: daysAgo(41),
    },
    {
      id: "m4",
      text: "CI on billing-api needs Node 24; older images fail the lockfile check",
      kind: "lesson",
      createdAt: daysAgo(3),
      confirmedAt: daysAgo(3),
    },
    {
      id: "m5",
      text: "Code freeze for the launch",
      kind: "rule",
      createdAt: daysAgo(1),
      confirmedAt: daysAgo(1),
      expiresAt: "2026-12-19",
    },
    ...[
      "Storybook runs on port 6006; the docs site uses 4321",
      "Release notes are written in changelog.ts before tagging",
      "Prefer one PR per project over a combined branch",
      "The parser's benchmarks live in benches/; run them before merging",
      "Order emails go out through Postmark, not SES",
      "Screenshots in PRs use the light theme",
      "Never touch the legacy /v1 checkout routes",
    ].map((text, i): PlayMemory => ({
      id: `m${i + 6}`,
      text,
      kind: i % 2 === 0 ? "fact" : "decision",
      createdAt: daysAgo(i + 2),
      confirmedAt: daysAgo(i + 2),
    })),
  ],
  shared: [
    {
      id: "s1",
      text: "Name is Ken; works from Sydney (AEDT)",
      kind: "fact",
      createdAt: daysAgo(20),
      confirmedAt: daysAgo(20),
    },
    {
      id: "s2",
      text: "Prefers short answers and a recommendation over a menu",
      kind: "preference",
      createdAt: daysAgo(8),
      confirmedAt: daysAgo(8),
    },
  ],
};
import {
  a,
  at,
  CHANNELS_DIR,
  coderPath,
  DEMO_LEADS,
  JOB_SESSIONS,
  jobFrom,
  LAUNCH_SESSION,
  project,
  replyFrom,
  ROOT,
  seedChannels,
  seedHistory,
  seedRequests,
  STORE_SESSION,
  u,
} from "./seed";

let channels = seedChannels();
let requests = seedRequests();
let history = seedHistory();
let picks = 0;
let leadsGiven = 0;
const failLoad = new URLSearchParams(location.search).has("fail");
let current: { cwd: string; sessionPath: string | null } = {
  cwd: `${CHANNELS_DIR}/store`,
  sessionPath: STORE_SESSION,
};
const playState = (): PlayState => ({ channels, requests });
const channelAt = (cwd: string) => channels.find((ch) => ch.dir === cwd) ?? null;
/** The channel and project a coder session belongs to, its job live or ended. */
function coderAt(
  sessionPath: string | null,
): { channel: PlayChannelState; project: string } | null {
  const job = sessionPath ? JOB_SESSIONS[sessionPath] : undefined;
  const channel = job ? channels.find((ch) => ch.id === job.channelId) : undefined;
  return job && channel ? { channel, project: job.project } : null;
}
/** As the sidecar reports it: a captain's channel, or a coder's channel and project. */
function playAt(): { channelId: string; project: string | null } | null {
  const lead = channelAt(current.cwd);
  if (lead) return { channelId: lead.id, project: null };
  const job = coderAt(current.sessionPath);
  return job ? { channelId: job.channel.id, project: job.project } : null;
}
const changeChannel = (id: unknown, change: (ch: PlayChannelState) => PlayChannelState): void => {
  channels = channels.map((ch) => (ch.id === id ? change(ch) : ch));
};

// ── Fake backend ─────────────────────────────────────────────────────────────
type Args = Record<string, unknown>;
const str = (v: unknown): string => (typeof v === "string" ? v : "");

const agentState = (): Args => ({
  provider: "anthropic",
  model: "claude-sonnet-4-6",
  cwd: current.cwd,
  sessionPath: current.sessionPath,
  mode: "code",
  // As the sidecar marks them: a captain's and a coder's sessions are Play's.
  play: playAt() !== null,
  playAt: playAt(),
  running: false,
  runState: "idle",
  thinkingLevel: "medium",
  supportedThinkingLevels: ["low", "medium", "high"],
  planMode: false,
  contextWindow: 200000,
  gitBranch: "main",
  isGitRepo: !channelAt(current.cwd),
  gitDirtyFileCount: 0,
  supportsVideo: false,
  autopilot: false,
  kenProvider: "anthropic",
  kenModel: "claude-sonnet-4-6",
  kenModelOverride: false,
  tasks: [],
});

const projects = ["aurora-store", "landing-page", "rusty-parser"].map((name, i) => ({
  name,
  path: `${ROOT}/${name}`,
  lastActiveMs: at(i * 60),
  lastActiveDisplay: ["4m ago", "1h ago", "2h ago"][i],
  sources: ["gg-coder"],
}));

const fixed: Record<string, unknown> = {
  sidecar_port: 45678,
  app_settings_get: { projectsRoot: ROOT, configured: true },
  app_auth_status: {
    providers: [
      {
        value: "anthropic",
        label: "Anthropic",
        description: "Claude models",
        methods: ["apikey"],
        connected: true,
      },
    ],
  },
  agent_models: {
    models: [
      {
        id: "claude-sonnet-4-6",
        name: "Claude Sonnet 4.6",
        provider: "anthropic",
        supportsThinking: true,
        contextWindow: 200000,
      },
    ],
  },
  agent_commands: { commands: [] },
  agent_tasks: { tasks: [] },
  agent_memories: { memories: [] },
  agent_serve_status: { running: false, configured: false },
  agent_projects: { projects },
  agent_sessions: { sessions: [] },
  agent_goals: { goals: [] },
  agent_background_sessions: { sessions: [] },
  list_window_sessions: [],
  permissions_status: { screenRecording: true, accessibility: true, microphone: true },
};

/** Event listeners the app registered (event name → callback ids). */
const listeners = new Map<string, Set<number>>();
let nextId = 1;

/** Answer one command the app sent, as the Rust shell and sidecar would. */
function answer(cmd: string, args: Args): unknown {
  if (cmd === "plugin:event|listen") {
    const name = str(args.event);
    if (!listeners.has(name)) listeners.set(name, new Set());
    listeners.get(name)?.add(Number(args.handler));
    return nextId++;
  }
  if (cmd.startsWith("plugin:updater|")) throw new Error("no updates in the demo room");
  // The browser stand-in's folder picker (Tauri keeps its real dialog): sample projects.
  if (cmd === "plugin:dialog|open") {
    // Fresh ones on each pick, so a channel can be filled to its 20.
    const names = [
      "docs-site",
      "mobile-app",
      "admin-panel",
      "billing-api",
      "marketing-site",
      "design-system",
      "data-pipeline",
      "auth-service",
    ];
    const picked = names.map((n) => `${ROOT}/${picks > 0 ? `${n}-${picks + 1}` : n}`);
    picks++;
    return (args.options as { multiple?: boolean } | undefined)?.multiple ? picked : picked[0];
  }
  if (cmd.startsWith("plugin:")) return null;
  switch (cmd) {
    case "window_restore_target":
      return { mode: "code", cwd: `${CHANNELS_DIR}/store`, sessionPath: STORE_SESSION };
    case "agent_state":
      return agentState();
    case "agent_history":
      return { history: history[current.sessionPath ?? ""] ?? [] };
    case "select_project":
      current = { cwd: str(args.cwd), sessionPath: str(args.sessionPath) || null };
      void onOpened();
      return null;
    case "agent_play_state":
      if (failLoad) throw new Error("unknown session");
      return playState();
    case "agent_play_channel_create": {
      const input = args.input as { name: string };
      const id = input.name.toLowerCase().replace(/\W+/g, "-");
      const lead = DEMO_LEADS[leadsGiven++ % DEMO_LEADS.length]!;
      const made: PlayChannelState = {
        id,
        name: input.name,
        lead,
        folders: [],
        about: {},
        coders: [],
        watch: { ci: true, pr: true },
        projectWatch: {},
        allowSteps: [],
        createdAt: new Date().toISOString(),
        dir: `${CHANNELS_DIR}/${id}`,
        status: "idle",
        reading: [],
      };
      channels = [...channels, made];
      broadcast();
      const { dir: _dir, status: _status, reading: _reading, ...stored } = made;
      return { channel: { ...stored, jobs: [] } };
    }
    case "agent_play_channel_update": {
      const input = args.input as PlayChannelUpdateInput;
      changeChannel(args.id, (ch) => {
        let next = { ...ch, ...(input.name ? { name: input.name } : {}) };
        if (input.watch) next = { ...next, ...applyWatch(next, null, input.watch) };
        const one = input.projectWatch;
        if (one) next = { ...next, ...applyWatch(next, one.folder, one.watch) };
        const allow = input.allowSteps;
        if (allow) {
          const kept = next.allowSteps.filter((k) => allow[k] !== false);
          const added = (Object.keys(allow) as (keyof typeof allow)[]).filter(
            (k) => allow[k] && !kept.includes(k),
          );
          next = { ...next, allowSteps: [...kept, ...added] };
        }
        return next;
      });
      broadcast();
      return { channel: channels.find((ch) => ch.id === args.id) };
    }
    case "agent_play_folder_add":
    case "agent_play_folder_remove": {
      const add = cmd === "agent_play_folder_add";
      const path = str(args.path);
      let folders: string[] = [];
      changeChannel(args.id, (ch) => {
        folders = add
          ? [...ch.folders.filter((f) => f !== path), path]
          : ch.folders.filter((f) => f !== path);
        const about = { ...ch.about };
        const projectWatch = { ...ch.projectWatch };
        if (!add) delete about[path];
        if (!add) delete projectWatch[path];
        const watch = args.watch as Partial<PlayWatch> | undefined;
        if (add && watch) projectWatch[path] = { ...ch.watch, ...watch };
        return {
          ...ch,
          folders,
          about,
          projectWatch,
          coders: ch.coders.filter((k) => folders.includes(k.project)),
        };
      });
      broadcast();
      if (add) demoRead(str(args.id), path);
      return { folders };
    }
    case "agent_play_about_set": {
      const folder = str(args.folder);
      changeChannel(args.id, (ch) => ({ ...ch, about: { ...ch.about, [folder]: str(args.text) } }));
      broadcast();
      return { about: channels.find((ch) => ch.id === args.id)?.about ?? {} };
    }
    case "agent_play_about_refresh":
      demoRead(str(args.id), str(args.folder));
      return { ok: true };
    case "agent_play_channel_remove":
      channels = channels.filter((ch) => ch.id !== args.id);
      broadcast();
      return null;
    case "agent_play_memory":
      return {
        channel: demoMemory.channel,
        shared: demoMemory.shared,
        channelMax: 80,
        sharedMax: 20,
      };
    case "agent_play_memory_delete": {
      const id = str(args.memoryId);
      demoMemory.channel = demoMemory.channel.filter((m) => m.id !== id);
      demoMemory.shared = demoMemory.shared.filter((m) => m.id !== id);
      return { ok: true };
    }
    case "agent_play_answer":
      settle(str(args.sessionId));
      return null;
    case "agent_prompt":
      void lightReply(str(args.text));
      return null;
    case "agent_new_session": {
      // A fresh, empty conversation in the same place, as the sidecar starts one.
      current = { ...current, sessionPath: `${current.cwd}/session-${Date.now()}.jsonl` };
      emit("session_reset", { sessionPath: current.sessionPath });
      return null;
    }
  }
  return cmd in fixed ? fixed[cmd] : null;
}

interface TauriInternals {
  convertFileSrc: (path: string, protocol?: string) => string;
  runCallback: (id: number, data: unknown) => void;
}
const w = window as unknown as { __TAURI_INTERNALS__?: TauriInternals; __ggDemo?: boolean };
/** Hands an event to the app's listener, in Tauri or in the browser stand-in. */
let deliver: (id: number, data: unknown) => void = () => {};

/** Window, app and log plugins stay real in Tauri, so the window still drags and logs. */
const REAL = /^plugin:(window|webview|app|log|os|dialog|opener)\|/;

function install(): void {
  const tauri = w.__TAURI_INTERNALS__;
  if (tauri) {
    // Tauri's invoke is locked, but it posts every command through fetch, which isn't.
    const ipcBase = tauri.convertFileSrc("", "ipc");
    const realFetch = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (!url.startsWith(ipcBase)) return realFetch(input, init);
      const cmd = decodeURIComponent(url.slice(ipcBase.length));
      if (REAL.test(cmd)) return realFetch(input, init);
      let args: Args = {};
      if (typeof init?.body === "string") {
        try {
          args = JSON.parse(init.body) as Args;
        } catch {
          /* not JSON: no arguments the demo reads */
        }
      }
      try {
        return new Response(JSON.stringify(answer(cmd, args) ?? null), {
          headers: { "Tauri-Response": "ok", "Content-Type": "application/json" },
        });
      } catch (e) {
        return new Response(e instanceof Error ? e.message : String(e), {
          headers: { "Tauri-Response": "error", "Content-Type": "text/plain" },
        });
      }
    };
    deliver = (id, data) => tauri.runCallback(id, data);
    return;
  }
  // A plain browser: stand in for the whole Tauri bridge.
  const callbacks = new Map<number, (data: unknown) => void>();
  deliver = (id, data) => callbacks.get(id)?.(data);
  Object.assign(window, {
    __TAURI_INTERNALS__: {
      metadata: {
        currentWindow: { label: "main" },
        currentWebview: { windowLabel: "main", label: "main" },
      },
      plugins: {},
      convertFileSrc: (p: string) => p,
      transformCallback(cb: (data: unknown) => void) {
        const id = nextId++;
        callbacks.set(id, cb);
        return id;
      },
      unregisterCallback(id: number) {
        callbacks.delete(id);
      },
      invoke: async (cmd: string, args: Args = {}) =>
        cmd === "plugin:app|version" ? "0.141.0" : answer(cmd, args),
    },
    __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener() {} },
  });
}

function emit(type: string, data: Args = {}): void {
  for (const id of listeners.get("agent-event") ?? []) {
    deliver(id, { event: "agent-event", id, payload: { type, data } });
  }
}
const broadcast = (): void => emit("play_state", playState() as unknown as Args);

/** The demo's project reader: a made-up description a moment later (fictional, like the seed). */
function demoRead(channelId: string, folder: string): void {
  const mark = (reading: boolean): void => {
    channels = channels.map((ch) =>
      ch.id === channelId
        ? {
            ...ch,
            reading: reading
              ? [...ch.reading.filter((f) => f !== folder), folder]
              : ch.reading.filter((f) => f !== folder),
          }
        : ch,
    );
  };
  mark(true);
  broadcast();
  setTimeout(
    () => {
      const name = folder.split("/").pop() ?? folder;
      channels = channels.map((ch) =>
        ch.id === channelId && ch.folders.includes(folder)
          ? {
              ...ch,
              about: { ...ch.about, [folder]: `Demo project ${name}.\nSample description.` },
            }
          : ch,
      );
      mark(false);
      broadcast();
      // Staggered, so the reading bar fills a project at a time.
    },
    1500 + Math.random() * 5000,
  );
}
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

// A request answered (tray or band): its coder finishes its job and leaves the sidebar.
function settle(sessionId: string): void {
  const request = requests.find((r) => r.sessionId === sessionId);
  requests = requests.filter((r) => r.sessionId !== sessionId);
  if (request?.project && !requests.some((r) => r.sessionId === sessionId))
    endJob(request.channelId, request.project);
  broadcast();
}

function endJob(channelId: string, path: string): void {
  changeChannel(channelId, (ch) => {
    const coders = ch.coders.filter((k) => k.project !== path);
    const asking = coders.some((k) => k.status === "asking");
    const working = coders.some((k) => k.status === "working");
    return { ...ch, coders, status: asking ? "asking" : working ? "working" : "idle" };
  });
}

function setCoder(
  channelId: string,
  path: string,
  change: Partial<PlayChannelState["coders"][number]>,
): void {
  changeChannel(channelId, (ch) => {
    const coders = ch.coders.map((k) => (k.project === path ? { ...k, ...change } : k));
    const asking = coders.some((k) => k.status === "asking");
    const working = coders.some((k) => k.status === "working");
    return { ...ch, coders, status: asking ? "asking" : working ? "working" : "idle" };
  });
}

// ── Live moments ─────────────────────────────────────────────────────────────
let runToken = 0;

async function stream(text: string, token: number): Promise<boolean> {
  for (const chunk of text.match(/.{1,14}(\s|$)|.+/g) ?? [text]) {
    if (token !== runToken) return false;
    emit("text_delta", { text: chunk });
    await wait(45);
  }
  return true;
}

async function tools(list: [string, Args, string][], token: number): Promise<boolean> {
  for (const [name, args, result] of list) {
    if (token !== runToken) return false;
    const id = `demo-${nextId++}`;
    emit("tool_call_start", { toolCallId: id, name, args });
    await wait(700);
    emit("tool_call_end", { toolCallId: id, result, isError: false });
    await wait(200);
  }
  return true;
}

function endRun(): void {
  emit("turn_end", {
    usage: { inputTokens: 9200, outputTokens: 420, cacheRead: 30100, cacheWrite: 900 },
  });
  emit("agent_done", {});
  emit("run_end", {});
}

const SUMMARY_REPORT =
  "Done. Fees now sit under one **Fees** line that opens to show each one, and the second total is gone.\n\n- `Summary.tsx`: grouped the fee rows\n- Tests pass (18/18)";
const STORE = project("aurora-store");
const STORE_CODER = coderPath("store", "aurora-store", "summary");
const STORE_NEXT = coderPath("store", "aurora-store", "e2e");
const E2E_JOB = "Add e2e tests for checkout: the fee group, the single total, a failed card.";

/** aurora-store's job, played live: tools, its report, then the reply reaches the captain and the next job starts. */
async function coderRun(): Promise<void> {
  const token = ++runToken;
  await wait(700);
  emit("run_start", {});
  emit("thinking_delta", { text: "…" });
  const ok =
    (await tools(
      [
        ["read", { file_path: "src/checkout/Summary.tsx" }, "read 142 lines"],
        ["grep", { pattern: "serviceFee|deliveryFee", include: "*.tsx" }, "6 matches in 2 files"],
        ["edit", { file_path: "src/checkout/Summary.tsx" }, "2 edits applied"],
        ["bash", { command: "pnpm vitest run src/checkout" }, "Tests 18 passed (18)"],
      ],
      token,
    )) && (await stream(SUMMARY_REPORT, token));
  if (!ok) return;
  endRun();
  history[STORE_CODER] = [...(history[STORE_CODER] ?? []), a(SUMMARY_REPORT, 0)];
  // The waiting job starts in a fresh session of its own.
  setCoder("store", STORE, {
    status: "working",
    queued: 0,
    sessionPath: STORE_NEXT,
    title: "Add e2e tests for checkout",
  });
  history[STORE_NEXT] = [u(E2E_JOB, 0, jobFrom("Taichō", "Add e2e tests for checkout"))];
  broadcast();
  replyToLead(
    STORE_SESSION,
    "aurora-store",
    "Checkout summary is tidied: fees grouped under one line, duplicate total gone. Tests pass (18/18).",
    "store",
    STORE_CODER,
  );
}

function replyToLead(
  leadSession: string,
  from: string,
  answer: string,
  channelId: string,
  sessionPath: string,
): void {
  const text = `Reply from ${from}:\n\n${answer}`;
  const job = sessionPath.replace(/^.*-([^-]+)\.jsonl$/, "$1");
  history[leadSession] = [
    ...(history[leadSession] ?? []),
    u(text, 0, replyFrom(from, channelId, job)),
  ];
  if (current.sessionPath === leadSession)
    emit("play_prompt", {
      text,
      playReply: { from, messageId: `m-${nextId++}`, project: project(from), sessionPath },
    });
}

/** A thread opened: aurora-store's run plays, and a coder's open question shows in its thread. */
async function onOpened(): Promise<void> {
  runToken++;
  const open = coderAt(current.sessionPath);
  if (!open) return;
  const coder = open.channel.coders.find((k) => k.sessionPath === current.sessionPath);
  if (current.sessionPath === STORE_CODER && coder?.status === "working") return coderRun();
  const request = requests.find((r) => r.sessionPath === current.sessionPath);
  if (request) {
    await wait(900);
    emit("ask_user", { id: request.askId, questions: request.questions });
  }
}

/** Typing in the demo gets a canned answer; no agent runs. */
async function lightReply(text: string): Promise<void> {
  const token = ++runToken;
  await wait(300);
  emit("run_start", {});
  emit("thinking_delta", { text: "…" });
  await wait(600);
  const channel = channelAt(current.cwd);
  const first = channel?.folders[0]?.split("/").pop();
  const reply = channel
    ? first
      ? `Got it. I'll start a job in **${first}** and tell you when its coder reports.\n\n> ${text.slice(0, 120)}\n\n(Demo room: no agent ran.)`
      : "Add a project first, and I'll send this to its coder.\n\n(Demo room: no agent ran.)"
    : "On it. My answer goes back to the captain when it's done.\n\n(Demo room: no agent ran.)";
  if (await stream(reply, token)) endRun();
}

// ── Demo panel ───────────────────────────────────────────────────────────────
const ACTIONS: [string, () => void][] = [
  ["Back to the app", () => location.assign("/")],
  [
    "Reset the room",
    () => {
      if (failLoad) return location.assign(location.pathname);
      channels = seedChannels();
      requests = seedRequests();
      history = seedHistory();
      broadcast();
      void onOpened();
    },
  ],
  [
    "Replay aurora-store's run",
    () => {
      const fresh = seedChannels().find((ch) => ch.id === "store")?.coders[0];
      changeChannel("store", (ch) => ({
        ...ch,
        coders: [...(fresh ? [fresh] : []), ...ch.coders.filter((k) => k.project !== STORE)],
      }));
      history[STORE_CODER] = seedHistory()[STORE_CODER] ?? [];
      delete history[STORE_NEXT];
      broadcast();
      void coderRun();
    },
  ],
  [
    "A reply lands",
    () =>
      replyToLead(
        LAUNCH_SESSION,
        "landing-page",
        "Mobile pass is done: the hero stacks under 720px and the CTA stays above the fold.",
        "launch",
        coderPath("launch", "landing-page", "hero"),
      ),
  ],
  [
    "New request",
    () => {
      requests = [
        ...requests,
        {
          sessionId: "live-launch-landing-page",
          channelId: "launch",
          project: project("landing-page"),
          sessionPath: coderPath("launch", "landing-page", "pricing"),
          askId: `ask-landing-${nextId++}`,
          questions: [
            {
              id: "font",
              question: "Swap the hero font to Inter?",
              kind: "confirm",
              detail: "Loads one more font file",
            },
          ],
        },
      ];
      setCoder("launch", project("landing-page"), { status: "asking" });
      broadcast();
    },
  ],
  [
    "A watcher notice",
    () => {
      const text =
        "CI failed in rusty-parser: CI on main.\n\nDecide whether to start a job for this (start_job, with the ci or pr recipe), or just tell the user.";
      history[STORE_SESSION] = [...(history[STORE_SESSION] ?? []), u(text, 0, jobFrom("GG watch"))];
      if (current.sessionPath === STORE_SESSION)
        emit("play_prompt", {
          text,
          playMessage: { from: "GG watch", messageId: `m-${nextId++}` },
        });
    },
  ],
  [
    "No channels",
    () => {
      channels = [];
      requests = [];
      broadcast();
    },
  ],
  ["Channels fail to load", () => location.assign(`${location.pathname}?fail`)],
];

const PANEL_CSS = `
.demo-panel { position: fixed; right: 0; top: 50%; transform: translateY(-50%); z-index: 99999; display: flex; align-items: center; font: 12px/1.3 system-ui, sans-serif; }
.demo-panel > button { writing-mode: vertical-rl; padding: 10px 4px; border: 1px solid #ffffff22; border-right: 0; border-radius: 8px 0 0 8px; background: #2a2a2e; color: #ccc; cursor: pointer; }
.demo-panel ul { display: none; margin: 0; padding: 8px; list-style: none; background: #2a2a2e; border: 1px solid #ffffff22; border-right: 0; border-radius: 8px 0 0 8px; }
.demo-panel[data-open] ul { display: grid; gap: 4px; }
.demo-panel li button { width: 100%; padding: 6px 10px; border: 0; border-radius: 6px; background: #ffffff10; color: #eee; text-align: left; cursor: pointer; }
.demo-panel li button:hover { background: #ffffff22; }`;

function panel(): void {
  const css = document.createElement("style");
  css.textContent = PANEL_CSS;
  const root = document.createElement("div");
  root.className = "demo-panel";
  const list = document.createElement("ul");
  for (const [label, run] of ACTIONS) {
    const item = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.onclick = run;
    item.append(b);
    list.append(item);
  }
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.textContent = "Demo";
  toggle.onclick = () => root.toggleAttribute("data-open");
  root.append(list, toggle);
  document.head.append(css);
  document.body.append(root);
}

w.__ggDemo = true;
install();
panel();
await import("../main");
void onOpened();
