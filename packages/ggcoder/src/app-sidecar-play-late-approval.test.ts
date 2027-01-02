import fs from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it } from "vitest";
import { bundleFromSource } from "./test-support/source-bundle.js";

/**
 * A risky step approved after its deadline, end to end: the real daemon, a
 * scripted model, a captain and its coder. The late yes must run the step
 * without asking twice, and the captain must hear that it ran.
 */
const SIDECAR_SOURCE = path.join(path.dirname(fileURLToPath(import.meta.url)), "app-sidecar.ts");

interface ChatRequest {
  messages?: { role?: string; content?: unknown }[];
  tools?: { function?: { name?: string } }[];
}
type Reply = { text: string } | { tool: string; args: Record<string, unknown> };
interface PlayStateBody {
  channels: Array<{ dir: string; folders: string[] }>;
  requests: Array<{ sessionId: string; askId: string; requestAt?: number }>;
}

let home: string;
let project: string;
let bundle: string;
let daemon: ChildProcess;
let model: http.Server;
let port = 0;
let token = "";
/** Coder messages the captain's model was sent, in order. */
let heard: string[];

function scriptedReply(body: ChatRequest): Reply {
  const tools = new Set((body.tools ?? []).map((t) => t.function?.name));
  // Everything since the model last spoke: the app can add a note after the prompt.
  const messages = body.messages ?? [];
  const fresh = messages.slice(messages.map((m) => m.role).lastIndexOf("assistant") + 1);
  const said = JSON.stringify(fresh.filter((m) => m.role !== "system").map((m) => m.content));
  const afterTool = fresh.some((m) => m.role === "tool");
  if (tools.has("start_job")) {
    if (afterTool) return { text: "Started." };
    if (said.includes("START_IT")) {
      return { tool: "start_job", args: { project: "app", title: "Push it", text: "PUSH_IT" } };
    }
    if (said.includes("Reply from app")) heard.push(said);
    return { text: "Noted." };
  }
  if (!tools.has("bash")) return { text: "An app." };
  if (afterTool) {
    return { text: said.includes("Blocked by Play") ? "Push is waiting." : "Push went through." };
  }
  // Outside a repository, so a push that is let through fails harmlessly.
  if (said.includes("PUSH_IT") || said.includes("Late answer to")) {
    return { tool: "bash", args: { command: "git push" } };
  }
  return { text: "Done." };
}

function sendReply(res: http.ServerResponse, reply: Reply): void {
  const delta =
    "text" in reply
      ? { role: "assistant", content: reply.text }
      : {
          role: "assistant",
          tool_calls: [
            {
              index: 0,
              id: `call_${reply.tool}`,
              type: "function",
              function: { name: reply.tool, arguments: JSON.stringify(reply.args) },
            },
          ],
        };
  const base = {
    id: "chatcmpl-test",
    object: "chat.completion.chunk",
    created: 0,
    model: "deepseek-v4-pro",
  };
  const finish = "text" in reply ? "stop" : "tool_calls";
  const usage = { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 };
  res.writeHead(200, { "content-type": "text/event-stream" });
  for (const frame of [
    { ...base, choices: [{ index: 0, delta, finish_reason: null }] },
    { ...base, choices: [{ index: 0, delta: {}, finish_reason: finish }] },
    { ...base, choices: [], usage },
  ]) {
    res.write(`data: ${JSON.stringify(frame)}\n\n`);
  }
  res.end("data: [DONE]\n\n");
}

async function call<T = Record<string, unknown>>(
  method: string,
  url: string,
  body?: unknown,
  session?: string,
): Promise<T> {
  const res = await fetch(`http://127.0.0.1:${port}${url}`, {
    method,
    headers: {
      "x-gg-token": token,
      "content-type": "application/json",
      ...(session ? { "x-gg-session": session } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  expect(res.ok, `${method} ${url}: ${res.status} ${text}`).toBe(true);
  return (text ? JSON.parse(text) : {}) as T;
}

async function waitFor(ready: () => boolean | Promise<boolean>, label: string): Promise<void> {
  const deadline = Date.now() + 30_000;
  while (!(await ready())) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${label}`);
    await new Promise((r) => setTimeout(r, 25));
  }
}

const playState = () => call<PlayStateBody>("GET", "/play");

beforeEach(async () => {
  heard = [];
  bundle = await bundleFromSource(SIDECAR_SOURCE);
  // The deadline is five minutes in Play.
  const source = await fs.readFile(bundle, "utf8");
  const deadline = /ASK_USER_PLAY_DEADLINE_MS = [^;]+;/g;
  expect(source.match(deadline)).toHaveLength(1);
  await fs.writeFile(bundle, source.replace(deadline, "ASK_USER_PLAY_DEADLINE_MS = 500;"));

  home = await fs.mkdtemp(path.join(os.tmpdir(), "gg-late-home-"));
  const work = path.join(home, "work");
  project = path.join(work, "app");
  await fs.mkdir(project, { recursive: true });
  await fs.mkdir(path.join(home, ".gg"), { recursive: true });
  model = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => {
      raw += c;
    });
    req.on("end", () => sendReply(res, scriptedReply(JSON.parse(raw || "{}") as ChatRequest)));
  });
  await new Promise<void>((resolve) => model.listen(0, "127.0.0.1", resolve));
  await fs.writeFile(
    path.join(home, ".gg", "auth.json"),
    JSON.stringify({
      deepseek: {
        accessToken: "sk-test",
        refreshToken: "",
        expiresAt: Date.now() + 1_000_000_000,
        baseUrl: `http://127.0.0.1:${(model.address() as AddressInfo).port}/v1`,
      },
    }),
  );
  await fs.writeFile(
    path.join(home, ".gg", "settings.json"),
    JSON.stringify({ provider: "deepseek", model: "deepseek-v4-pro", autoCompact: false }),
  );
  const child = spawn(process.execPath, [bundle], {
    cwd: work,
    env: {
      ...process.env,
      HOME: home,
      USERPROFILE: home,
      GG_APP_CWD: work,
      GG_APP_PORT: "0",
    },
    stdio: ["ignore", "pipe", "ignore"],
  });
  daemon = child;
  await new Promise<void>((resolve, reject) => {
    let out = "";
    child.stdout.on("data", (data) => {
      out += data;
      const match = /GG_APP_LISTENING (\d+) (\S+)/.exec(out);
      if (!match?.[1] || !match[2]) return;
      port = Number(match[1]);
      token = match[2];
      resolve();
    });
    child.on("error", reject);
    child.on("exit", (code) => reject(new Error(`daemon exited (${code}): ${out}`)));
  });
}, 60_000);

afterEach(async () => {
  if (daemon.exitCode === null && daemon.signalCode === null) {
    const closed = new Promise<void>((resolve) => daemon.once("close", () => resolve()));
    daemon.kill("SIGKILL");
    await closed;
  }
  model.closeAllConnections();
  await new Promise<void>((resolve) => model.close(() => resolve()));
  const options = { recursive: true, force: true, maxRetries: 10, retryDelay: 100 };
  await fs.rm(home, options);
  await fs.rm(path.dirname(bundle), options);
});

it("runs a step approved late without asking again, and tells the captain", async () => {
  await call("POST", "/play/channels", { name: "web" });
  await call("POST", "/play/channels/web/folders", { path: project });
  await call("PUT", "/play/channels/web/about", { folder: project, text: "The app." });
  const dir = (await playState()).channels[0]?.dir;
  const { sessionId } = await call<{ sessionId: string }>("POST", "/session", {
    mode: "code",
    cwd: dir,
  });
  await call("POST", "/prompt", { text: "START_IT" }, sessionId);

  await waitFor(() => heard.length === 1, "the job's reply");
  expect(heard[0]).toContain("Push is waiting.");
  const [open, ...others] = (await playState()).requests;
  expect(open?.requestAt).toBeGreaterThan(0);
  expect(others).toEqual([]);
  await call("POST", "/play/answer", {
    sessionId: open?.sessionId,
    askId: open?.askId,
    answers: { approve: "job" },
  });

  await waitFor(() => heard.length === 2, "the coder's follow-up");
  expect(heard[1]).toContain("Update, replacing this coder's last reply");
  expect(heard[1]).toContain("Push went through.");
  expect((await playState()).requests).toEqual([]);
}, 90_000);
