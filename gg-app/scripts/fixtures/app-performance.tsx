import { bridge } from "./motion-bridge";
import { emit } from "@tauri-apps/api/event";
import { createRoot } from "react-dom/client";
import App from "../../src/App";
import "../../src/App.css";
import { onAppReady } from "../../src/boot";
import { installMotionAttribute } from "../../src/window-motion";

import { installAppearance, DEFAULT_LOOK } from "../../src/appearance";
import { installResizeQuiet } from "../../src/resize-quiet";
import { installColorScheme } from "../../src/color-scheme";
import { tagPlatform } from "../../src/platform";
import { TURN_PAGE } from "../../src/transcript-window";
import { Dropdown } from "../../src/Dropdown";

const params = new URLSearchParams(location.search);
const size = params.get("size");
const scene = params.get("scene");
const count = size === "long" ? 112 : size === "medium" ? 40 : 12;
const cwd = "/fictional/bench";
const git = params.has("git");
if (params.has("lists")) localStorage.setItem("gg-sidebar-depth", JSON.stringify({ [cwd]: 100 }));
const session = (id: string) => ({
  id,
  path: `/sessions/${id}.jsonl`,
  preview: `${id} work`,
  lastActiveDisplay: "now",
  lastActiveMs: Date.now() - (id.startsWith("Archive") ? 86400000 : 0),
  messageCount: count,
});
let target = { mode: "code", cwd, sessionPath: session("Alpha").path };
let active = "Alpha";
const calls: Record<string, number> = {};
let lastReply: { path: string; time: number } | undefined;
const question = (id: string, i: number) => `${id} question ${i}`;
function historyPage(id: string, payload: unknown) {
  const { limit, before } = payload as { limit: number; before?: number };
  const end = before ?? count;
  const start = Math.max(0, end - 2 * limit);
  const history = Array.from({ length: end - start }, (_, index) => {
    const i = start + index;
    return {
      role: i % 2 ? "assistant" : "user",
      text:
        i % 2
          ? `**${id} reply ${i}**. ${"Reading anchor. ".repeat(8)}\n\n` +
            (i % 4 === 3 ? `\`\`\`ts\nconst answer = ${i};\n\`\`\`` : "A second paragraph.")
          : question(id, i),
      images: [],
      hook: null,
      command: false,
      compacted: false,
    };
  });
  return { history, before: start || undefined };
}
const windows = () => [{ ...target, label: "main", title: null, status: "idle" }];
bridge.override = (command, payload) => {
  calls[command] = (calls[command] ?? 0) + 1;
  switch (command) {
    case "live_preview_start":
      return { running: false, url: null, target: null, needsUrl: true };
    case "window_restore_target":
      return target;
    case "agent_state":
      return {
        ...target,
        ...(git && { isGitRepo: true, gitBranch: "main", gitDirtyFileCount: 199 }),
        provider: "anthropic",
        model: "fixture-model",
        contextWindow: 200000,
        running: false,
      };
    case "agent_git_ship_state":
      if (!git) return undefined;
      return {
        state: {
          branch: "main",
          defaultBranch: "main",
          hasRemote: false,
          upstream: null,
          ahead: 0,
          behind: 0,
          changes: 199,
          gh: false,
          pr: null,
        },
        action: { kind: "commit", label: "Commit", target: "main", reason: null, canBranch: true },
        locked: null,
      };
    case "agent_git_overview":
      return {
        changes: Array.from({ length: 199 }, (_, i) => ({
          path: `src/item${i}.ts`,
          status: "M",
          added: 3,
          removed: 1,
        })),
        pulls: null,
        issues: null,
      };
    case "agent_git_branches":
      return {
        current: "main",
        locked: null,
        sharedWith: null,
        branches: Array.from({ length: 199 }, (_, i) => ({
          name: i ? `topic${i}` : "main",
          current: !i,
          updatedAt: Date.now(),
          worktree: null,
        })),
      };
    case "agent_commands":
      return {
        commands: scene ? [{ name: "help", description: "Fixture help", aliases: [] }] : [],
      };
    case "agent_files":
      return { files: [{ name: "example.ts", path: "src/example.ts" }] };
    case "agent_stream_watch":
      return { source: null, owner: null, watching: false };
    case "agent_keep_awake_get":
      return { enabled: false };
    case "permissions_status":
      return { applicable: false, granted: false };
    case "plugin:window|set_theme":
      return null;
    case "agent_skills":
      return { skills: [] };
    case "agent_play_state":
      return { channels: [], requests: [] };
    case "app_auth_status":
      return { providers: [], localConnected: true };
    case "agent_projects":
      return {
        projects: (scene ? ["bench", "other"] : ["bench"]).map((name) => ({
          name,
          path: `/fictional/${name}`,
          lastActiveMs: Date.now(),
          lastActiveDisplay: "now",
          sources: ["ggcoder"],
        })),
      };
    case "agent_sessions":
      return {
        sessions:
          (payload as { cwd: string }).cwd === cwd
            ? [
                session("Alpha"),
                session("Beta"),
                session("Gamma"),
                ...(params.has("lists")
                  ? Array.from({ length: 97 }, (_, i) => session(`Archive${i}`))
                  : []),
              ]
            : [],
        hasMore: false,
      };
    case "agent_history": {
      const id = active;
      const path = target.sessionPath;
      const reply = () => {
        const result = id === "New" ? { history: [] } : historyPage(id, payload);
        lastReply = { path, time: performance.now() };
        return result;
      };
      const delay = Number(params.get("replyDelay"));
      return delay > 0
        ? new Promise((resolve) => setTimeout(() => resolve(reply()), delay))
        : reply();
    }
    case "agent_history_preview": {
      const id = (payload as { path: string }).path.split("/").pop()!.split(".")[0];
      // The first hover answers after the next selection.
      return new Promise((resolve) =>
        setTimeout(() => resolve(historyPage(id, payload)), id === "Gamma" ? 45 : 4),
      );
    }
    case "list_window_sessions":
      return windows();
    case "select_project": {
      const { mode, cwd, sessionPath } = payload as typeof target;
      active =
        mode === "chat"
          ? "Chat"
          : mode === "motion"
            ? "Motion"
            : (sessionPath?.split("/").pop()?.split(".")[0] ?? "New");
      target = { mode, cwd, sessionPath: sessionPath ?? session(active).path };
      return emit("window-sessions", windows());
    }
  }
};
const inputTimes: number[] = [];
document.addEventListener(
  "input",
  (e) => {
    const start = e.timeStamp;
    // The next task after the animation frame includes the frame's paint work.
    requestAnimationFrame(() => setTimeout(() => inputTimes.push(performance.now() - start), 0));
  },
  true,
);
let burstId = 0;
const bench = {
  nextBurst() {
    const id = ++burstId;
    const first = `Burst${id}`;
    const chunks = [first + " began. ", "A longer sentence. ".repeat(24), "Next ", `word${id}. `];
    return {
      first,
      full: chunks.join("").trim(),
      async send() {
        await bridge.emit({ type: "run_start", data: {} });
        for (let i = 0; i < 5; i++) {
          const toolCallId = `${id}-${i}`;
          await bridge.emit({
            type: "tool_call_start",
            data: { toolCallId, name: "read", args: { path: `src/item${i}.ts` } },
          });
          await bridge.emit({
            type: "tool_call_end",
            data: { toolCallId, result: "ok", isError: false },
          });
        }
        for (const [i, text] of chunks.entries()) {
          if (i) await new Promise((resolve) => setTimeout(resolve, i === 2 ? 90 : 12));
          await bridge.emit({ type: "text_delta", data: { text } });
        }
      },
    };
  },
  calls,
  inputTimes,
  get lastReply() {
    return lastReply;
  },
  get target() {
    return target;
  },
  ready: 0,
  async roundTrip() {
    const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const select = (name: string) =>
      document.querySelector<HTMLElement>(`.srow[title^="${name} work"]`)!.click();
    const chat = document.querySelector<HTMLElement>(".transcript")!;
    chat.scrollTop = Math.max(0, chat.scrollHeight - chat.clientHeight - 800);
    await frame();
    await frame();
    const nodes = Array.from(
      chat.querySelectorAll(":scope > :is(.user-msg, .assistant-msg, .user-turn)"),
    );
    const top =
      chat.getBoundingClientRect().top + (parseFloat(getComputedStyle(chat).scrollPaddingTop) || 0);
    const anchor = nodes.find((node) => node.getBoundingClientRect().bottom > top)!;
    const y = anchor.getBoundingClientRect().top;
    const text = anchor.textContent;
    const deadline = performance.now() + 5000;
    select("Beta");
    while (!bench.complete("Beta")) {
      if (performance.now() > deadline) throw Error("Beta did not load");
      await frame();
    }
    const reads = calls.agent_history!;
    const start = performance.now();
    select("Alpha");
    let first: number | undefined;
    let hydrated: number | undefined;
    let blank = 0;
    let drift = Infinity;
    do {
      await frame();
      const elapsed = performance.now() - start;
      const rows = Array.from(
        document.querySelectorAll(".transcript > :is(.user-msg, .assistant-msg, .user-turn)"),
      );
      if (!rows.length) blank++;
      const row = rows.find((node) => node.textContent === text);
      if (row) {
        drift = Math.abs(row.getBoundingClientRect().top - y);
        if (drift <= 1) first ??= elapsed;
      }
      if (calls.agent_history! > reads && bench.complete("Alpha")) hydrated ??= elapsed;
      if (performance.now() > deadline) throw Error("Alpha did not refresh");
    } while (hydrated === undefined || performance.now() - start < hydrated + 80);
    return {
      first_correct_ms: first ?? -1,
      hydration_ms: hydrated,
      blank_frames: blank,
      offset_drift_px: drift,
      retained_rows: nodes.filter((node) => node.isConnected).length,
      replaced_rows: nodes.filter((node) => !node.isConnected).length,
    };
  },
  complete(id: string, live?: string) {
    const rows = document.querySelectorAll(".transcript .user-msg");
    const replies = document.querySelectorAll(".transcript .assistant-msg");
    const mounted = Math.min(count, TURN_PAGE * 2);
    return (
      active === id &&
      rows.length === mounted / 2 &&
      Array.from(rows).every((el, i) => el.textContent === question(id, count - mounted + 2 * i)) &&
      document.querySelectorAll(".transcript .hljs-keyword").length === mounted / 4 &&
      replies.length === mounted / 2 + Number(live !== undefined) &&
      Array.from(replies).every((el, i) => {
        if (i === mounted / 2) return el.textContent?.trim() === live;
        const n = count - mounted + 2 * i + 1;
        const text = el.textContent ?? "";
        return (
          text.includes(`${id} reply ${n}.`) &&
          text.includes(n % 4 === 3 ? `const answer = ${n};` : "A second paragraph.")
        );
      }) &&
      !!document.querySelector(
        `.rail [aria-label="${id === "Chat" || id === "Motion" ? id : "Code"}"][aria-current]`,
      )
    );
  },
  async stream() {
    await bridge.emit({ type: "run_start", data: {} });
    await bridge.emit({ type: "text_delta", data: { text: "Live response. " } });
  },
  delta: (text: string) => bridge.emit({ type: "text_delta", data: { text } }),
};
Object.assign(window, { bench });
onAppReady(() => {
  bench.ready = performance.now();
});
document.getElementById("boot")?.remove();
document.documentElement.removeAttribute("data-booting");
installMotionAttribute();
// Leave the original switch reference unchanged. Scene runs use the workspace boot path.
if (scene) {
  tagPlatform();
  installResizeQuiet();
  installColorScheme();
  localStorage.setItem(
    "gg.appearance",
    JSON.stringify(
      scene === "plain"
        ? { ...DEFAULT_LOOK, motion: false }
        : { ...DEFAULT_LOOK, wallpaper: "glade" },
    ),
  );
  installAppearance();
}
createRoot(document.getElementById("root")!).render(
  <>
    <App />
    {params.has("dropdown") && (
      <div style={{ position: "fixed", left: 100, top: 100, zIndex: 9999 }}>
        <Dropdown
          label="Fixture choice"
          options={[
            { value: "1", label: "One" },
            { value: "2", label: "Two" },
          ]}
          value="1"
          onChange={() => {}}
        />
      </div>
    )}
  </>,
);
