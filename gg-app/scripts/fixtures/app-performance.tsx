import { bridge } from "./motion-bridge";
import { emit } from "@tauri-apps/api/event";
import { createRoot } from "react-dom/client";
import App from "../../src/App";
import "../../src/App.css";
import { onAppReady } from "../../src/boot";
import { installMotionAttribute } from "../../src/window-motion";

const count = new URLSearchParams(location.search).get("size") === "medium" ? 40 : 12;
const cwd = "/fictional/bench";
const session = (id: string) => ({
  id,
  path: `/sessions/${id}.jsonl`,
  preview: `${id} work`,
  lastActiveDisplay: "now",
  lastActiveMs: Date.now(),
  messageCount: count,
});
let target = { mode: "code", cwd, sessionPath: session("Alpha").path };
let active = "Alpha";
const calls: Record<string, number> = {};
const question = (id: string, i: number) => `${id} question ${i}`;
function history(id: string) {
  return Array.from({ length: count }, (_, i) => ({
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
  }));
}
const windows = () => [{ ...target, label: "main", title: null, status: "idle" }];
bridge.override = (command, payload) => {
  calls[command] = (calls[command] ?? 0) + 1;
  switch (command) {
    case "window_restore_target":
      return target;
    case "agent_state":
      return {
        ...target,
        provider: "anthropic",
        model: "fixture-model",
        contextWindow: 200000,
        running: false,
      };
    case "agent_commands":
      return { commands: [] };
    case "agent_skills":
      return { skills: [] };
    case "app_auth_status":
      return { providers: [], localConnected: true };
    case "agent_projects":
      return {
        projects: [
          {
            name: "bench",
            path: cwd,
            lastActiveMs: Date.now(),
            lastActiveDisplay: "now",
            sources: ["ggcoder"],
          },
        ],
      };
    case "agent_sessions":
      return {
        sessions:
          (payload as { cwd: string }).cwd === cwd
            ? [session("Alpha"), session("Beta"), session("Gamma")]
            : [],
        hasMore: false,
      };
    case "agent_history":
      return { history: history(active) };
    case "agent_history_preview": {
      const id = (payload as { path: string }).path.split("/").pop()!.split(".")[0];
      // The first hover answers after the next selection.
      return new Promise((resolve) =>
        setTimeout(() => resolve({ history: history(id) }), id === "Gamma" ? 45 : 4),
      );
    }
    case "list_window_sessions":
      return windows();
    case "select_project": {
      const { mode, cwd, sessionPath } = payload as typeof target;
      active = mode === "chat" ? "Chat" : (sessionPath?.split("/").pop()?.split(".")[0] ?? "Alpha");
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
const bench = {
  calls,
  inputTimes,
  ready: 0,
  complete(id: string) {
    const rows = document.querySelectorAll(".transcript .user-msg");
    return (
      active === id &&
      rows.length === count / 2 &&
      Array.from(rows).every((el, i) => el.textContent === question(id, 2 * i)) &&
      document.querySelectorAll(".transcript .hljs-keyword").length === count / 4 &&
      document.querySelector(".transcript")?.textContent?.includes(`${id} reply ${count - 1}`) &&
      !!document.querySelector(
        `.rail [aria-label="${id === "Chat" ? "Chat" : "Code"}"][aria-current]`,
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
createRoot(document.getElementById("root")!).render(<App />);
