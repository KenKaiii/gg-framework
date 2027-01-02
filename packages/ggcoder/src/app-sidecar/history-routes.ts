import type http from "node:http";
import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import type { ImageContent, Message, ToolResult, ToolResultContent } from "@kenkaiiii/gg-ai";
import type {
  HistoryPage,
  HistorySubAgent,
  PlayBubble,
  SubAgentStatePayload,
} from "@kenkaiiii/gg-protocol";
import { restoredAskAnswer } from "@kenkaiiii/gg-engine/internal/core/ask-user.js";
import { restoreAppErrorPayload } from "@kenkaiiii/gg-engine/internal/app-error.js";
import type {
  KenTurnPayload,
  AppMarkerPayload,
} from "@kenkaiiii/gg-engine/internal/core/session-manager.js";
import {
  normalizeAutopilotMarkersForHistory,
  normalizeAppMarkersForHistory,
  normalizeKenTurnsForHistory,
  getHistoryMessageVisibility,
  replayMessagesInOrder,
  restoreUserRow,
  restoreAssistantTexts,
  resolveRestoredCommand,
  extractToolImagePaths,
  extractToolVideoPaths,
  extractProofFile,
} from "@kenkaiiii/gg-engine/internal/core/session-history.js";
import type { Proof, VisualMedia } from "@kenkaiiii/gg-protocol";
import { imageSize } from "@kenkaiiii/gg-engine/internal/tools/device.js";
import { spawnedTasks } from "@kenkaiiii/gg-engine/internal/tools/subagent-shared.js";
import { PROMPT_COMMANDS } from "@kenkaiiii/gg-engine/internal/core/prompt-commands.js";
import {
  animatedPreview,
  downscaleForPreview,
  IMAGE_MEDIA_TYPES,
} from "@kenkaiiii/gg-engine/internal/utils/image.js";
import { readFileBounded } from "@kenkaiiii/gg-engine/internal/tools/operations.js";
import { json } from "./http.js";
import { type HistoryEntryForWire, type HistoryToolCall, detectHookKind } from "./history.js";
import type { SessionRouteContext } from "./route-context.js";
import type { AgentSession } from "@kenkaiiii/gg-engine/internal/core/agent-session.js";
import { parsePrAnswer, prRefFromUrl } from "./pr-card.js";
import type { LiveShellRun } from "./shell-runs.js";
import { workerOutcomes, type WorkerOutcome } from "./worker-outcomes.js";

type TrackedWorker = ReturnType<AgentSession["listSubAgents"]>[number];

const isActiveWorker = (worker: TrackedWorker): boolean =>
  worker.state === "starting" || worker.state === "running";

/** A worker's state for its row; its report and paths stay home. */
function workerState(worker: TrackedWorker, outcome?: WorkerOutcome): SubAgentStatePayload {
  return {
    agent_id: worker.agent_id,
    task_name: worker.task_name,
    // Closing an idle worker hides how its turn ended.
    state: isActiveWorker(worker) ? worker.state : (outcome ?? worker.state),
    started_at: worker.started_at,
    updated_at: worker.updated_at,
    elapsed_ms: worker.elapsed_ms,
    current_activity: worker.current_activity,
    turn_count: worker.turn_count,
    tool_use_count: worker.tool_use_count,
    token_usage: worker.token_usage,
    error: worker.error,
  };
}

/** Per task of a spawn's saved result: its agent id, null if it never started, undefined if unknown. */
function spawnedAgentIds(content: ToolResultContent): Array<string | null | undefined> {
  try {
    const parsed: unknown = JSON.parse(resultTexts(content).join("\n"));
    return (Array.isArray(parsed) ? parsed : [parsed]).map((entry: unknown) => {
      if (typeof entry !== "object" || entry === null) return undefined;
      const { agent_id: id, error } = entry as Record<string, unknown>;
      if (typeof id === "string") return id;
      return typeof error === "string" ? null : undefined;
    });
  } catch {
    return [];
  }
}

/**
 * The restored worker rows for one delegation call, as the transcript shows
 * them on reopen (`result`: null when none is saved). The call's result only
 * says a worker started, so how it is doing comes from the session's workers,
 * and from its saved outcome once the session no longer tracks it.
 */
export function restoredWorkerRows(
  call: { readonly id: string; readonly name: string; readonly args: Record<string, unknown> },
  result: { readonly content: ToolResultContent; readonly isError: boolean } | null,
  running = false,
  workers: readonly TrackedWorker[] = [],
  outcomes: ReadonlyMap<string, WorkerOutcome> = new Map(),
): HistorySubAgent[] {
  if (call.name === "spawn_agent") {
    // A refused call started no worker (live bug: a spawn blocked during a
    // goal's briefing came back after a restart as "3 critters didn't make
    // it back").
    if (result?.isError) return [];
    const ids = result ? spawnedAgentIds(result.content) : [];
    // One row per child: a batch call starts several.
    return spawnedTasks(call.args).flatMap((spawn, i): HistorySubAgent[] => {
      const agentId = ids[i];
      if (agentId === null) return [];
      // Mid-launch there is no id yet, but active workers never share a name.
      const worker = result
        ? workers.find((w) => w.agent_id === agentId)
        : workers.find((w) => isActiveWorker(w) && w.task_name === spawn.task_name);
      // Not started yet: its first live update adds the row.
      if (!result && running && !worker) return [];
      const id = worker?.agent_id ?? agentId ?? `${call.id}:${i}`;
      const outcome = outcomes.get(id);
      return [
        {
          id,
          agentName: spawn.task_name ?? spawn.agent,
          status: outcome === "failed" ? "error" : outcome === "interrupted" ? outcome : "done",
          toolUseCount: worker?.tool_use_count ?? 0,
          ...(worker ? { worker: workerState(worker, outcome) } : {}),
        },
      ];
    });
  }
  return [
    {
      id: call.id,
      agentName: typeof call.args.agent === "string" ? call.args.agent : undefined,
      status: result?.isError ? "error" : !result && running ? "running" : "done",
      toolUseCount: 0,
    },
  ];
}

/**
 * An animated preview for a restored generate_image GIF, read from its file:
 * the session only persists the first frame as a still, which would freeze it.
 * Null when the result is not a GIF or the file has gone.
 */
export async function restoredGifPreview(
  toolName: string | undefined,
  imgPath: string | undefined,
): Promise<string | null> {
  if (toolName !== "generate_image" || !imgPath) return null;
  if (path.extname(imgPath).toLowerCase() !== ".gif") return null;
  const info = await stat(imgPath).catch(() => null);
  if (!info?.isFile()) return null;
  // Reopening a chat re-renders every GIF in it; resize each file once.
  const key = `${imgPath}\0${info.mtimeMs}\0${info.size}`;
  const cached = gifPreviewCache.get(key);
  if (cached) return cached;
  const raw = await readFileBounded(imgPath).catch(() => null);
  if (!raw || raw.subarray(0, 4).toString("latin1") !== "GIF8") return null;
  const preview = await animatedPreview(raw);
  const src = `data:${preview.mediaType};base64,${preview.buffer.toString("base64")}`;
  gifPreviewCache.set(key, src);
  if (gifPreviewCache.size > GIF_PREVIEW_CACHE_SIZE) {
    gifPreviewCache.delete(gifPreviewCache.keys().next().value!);
  }
  return src;
}

const GIF_PREVIEW_CACHE_SIZE = 32;
const gifPreviewCache = new Map<string, string>();

/**
 * Downscaled previews by their source bytes, newest last: reopening a session
 * (or another with the same screenshots) skips resizing every image again.
 * Bounded by the previews' total size.
 */
const PREVIEW_CACHE_MAX_BYTES = 48 * 1024 * 1024;
const previewCache = new Map<string, string>();
const pendingPreviews = new Map<string, Promise<string>>();
let previewCacheBytes = 0;

/** The base64 preview of an image, from its base64 (`data`) or raw bytes. */
export async function cachedPreview(source: { data: string } | { raw: Buffer }): Promise<string> {
  const hash = createHash("sha256");
  if ("data" in source) hash.update("b64\0").update(source.data);
  else hash.update("raw\0").update(source.raw);
  const key = hash.digest("hex");
  const hit = previewCache.get(key);
  if (hit !== undefined) {
    previewCache.delete(key);
    previewCache.set(key, hit);
    return hit;
  }
  // A sidebar preview and the full history can be restoring the same screenshots concurrently.
  const pending = pendingPreviews.get(key);
  if (pending) return pending;
  const input = "data" in source ? Buffer.from(source.data, "base64") : source.raw;
  const resize = downscaleForPreview(input).then((buffer) => buffer.toString("base64"));
  pendingPreviews.set(key, resize);
  let preview: string;
  try {
    preview = await resize;
  } finally {
    pendingPreviews.delete(key);
  }
  previewCache.set(key, preview);
  previewCacheBytes += preview.length;
  for (const [oldKey, old] of previewCache) {
    if (previewCacheBytes <= PREVIEW_CACHE_MAX_BYTES) break;
    previewCache.delete(oldKey);
    previewCacheBytes -= old.length;
  }
  return preview;
}

/** Image previews resized at once while restoring: sharp works on the thread pool. */
const PREVIEW_CONCURRENCY = 4;

function createLimiter(max: number): <T>(task: () => Promise<T>) => Promise<T> {
  let active = 0;
  const waiting: Array<() => void> = [];
  return async (task) => {
    if (active >= max) await new Promise<void>((resolve) => waiting.push(resolve));
    active++;
    try {
      return await task();
    } finally {
      active--;
      waiting.shift()?.();
    }
  };
}

type ToolImage = { src: string; path?: string };

const resultTexts = (content: ToolResultContent): string[] =>
  typeof content === "string"
    ? [content]
    : content.flatMap((c) => (c.type === "text" && typeof c.text === "string" ? [c.text] : []));

const exists = (p: string): Promise<boolean> =>
  stat(p).then(
    (s) => s.isFile(),
    () => false,
  );

/** Recordings a browser/device result saved, with their posters, when the files still exist. */
export async function toolResultVideos(
  content: ToolResultContent,
  toolName: string | undefined,
): Promise<VisualMedia[]> {
  if (toolName !== "browser" && toolName !== "device") return [];
  const out: VisualMedia[] = [];
  for (const text of resultTexts(content)) {
    for (const file of extractToolVideoPaths(text)) {
      if (!(await exists(file))) continue;
      const poster = file.replace(/\.[^./\\]+$/, ".jpg");
      const hasPoster = poster !== file && (await exists(poster));
      // The poster is the video's own frame size: the card reserves it before loading.
      const size = hasPoster
        ? imageSize(await readFile(poster).catch(() => Buffer.alloc(0)))
        : undefined;
      out.push({
        kind: "video",
        path: file,
        mediaType: file.endsWith(".webm") ? "video/webm" : "video/mp4",
        ...(hasPoster ? { poster } : {}),
        ...(size ? { width: size.width, height: size.height } : {}),
      });
    }
  }
  return out;
}

/** The Proof a proof result recorded, as it stands now on disk. */
export async function toolResultProof(
  content: ToolResultContent,
  toolName: string | undefined,
): Promise<Proof | null> {
  if (toolName !== "proof") return null;
  for (const text of resultTexts(content)) {
    const file = extractProofFile(text);
    if (!file) continue;
    try {
      return JSON.parse(await readFile(file, "utf8")) as Proof;
    } catch {
      return null;
    }
  }
  return null;
}

/** Tools the chat shows as their own row; they stay out of tool blocks (gg-app tool-summary.ts). */
const OWN_ROW_TOOLS = new Set([
  "subagent",
  "spawn_agent",
  "generate_image",
  "ask_user",
  "update_progress",
  "enter_plan",
  "exit_plan",
]);
/** A restored row's output: enough for its preview and a good look. */
const HISTORY_TOOL_RESULT_CAP = 4_000;
const TARGET_ARGS = ["command", "file_path", "path", "pattern", "url", "query", "name", "action"];

/** The arguments a tool row words itself from; the rest (file bodies, edits) stays home. */
export function slimToolArgs(args: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of TARGET_ARGS) {
    const value = args[key];
    if (typeof value === "string") out[key] = value.slice(0, 2_000);
  }
  if (Array.isArray(args.urls))
    out.urls = args.urls.filter((u): u is string => typeof u === "string").slice(0, 10);
  if (Array.isArray(args.files))
    out.files = args.files
      .map((f) =>
        f && typeof f === "object" && typeof (f as { file_path?: unknown }).file_path === "string"
          ? { file_path: (f as { file_path: string }).file_path }
          : null,
      )
      .filter((f) => f !== null)
      .slice(0, 50);
  return out;
}

/** A tool result's words, cut to the history cap. */
export function toolResultText(content: ToolResultContent): string {
  const text =
    typeof content === "string"
      ? content
      : content
          .map((c) =>
            c.type === "text" && "text" in c && typeof c.text === "string" ? c.text : "",
          )
          .filter(Boolean)
          .join("\n");
  return text.length > HISTORY_TOOL_RESULT_CAP
    ? `${text.slice(0, HISTORY_TOOL_RESULT_CAP)}\n…`
    : text;
}

/**
 * The preview rows of one tool result's images (screenshots, generate_image),
 * in order. Persisted results keep the image bytes but not the live preview,
 * so each is downscaled again (or read from the cache).
 */
function toolResultImages(
  tr: { content: ToolResultContent },
  toolName: string | undefined,
  limit: <T>(task: () => Promise<T>) => Promise<T>,
): Promise<ToolImage[]> | null {
  if (typeof tr.content === "string") return null;
  const imageBlocks = tr.content.filter((c) => c.type === "image");
  if (imageBlocks.length === 0) return null;
  // Extract the path from the text block so the restored image stays
  // clickable (read / screenshot / generate_image formats).
  const textBlock = tr.content.find(
    (c) => c.type === "text" && "text" in c && typeof c.text === "string",
  );
  const textContent = textBlock && textBlock.type === "text" ? textBlock.text : "";
  const imgPaths = extractToolImagePaths(textContent);

  // Paths pair with image blocks in order (a tool saves one file per image).
  const jobs: Array<Promise<ToolImage | null>> = [];
  let blockIndex = 0;
  for (const block of imageBlocks) {
    if (block.type !== "image") continue;
    const imgPath = imgPaths[blockIndex++];
    jobs.push(
      limit(async () => {
        const animated = await restoredGifPreview(toolName, imgPath);
        if (animated) return { src: animated, path: imgPath };
        const preview = await cachedPreview({ data: block.data });
        return { src: `data:${block.mediaType};base64,${preview}`, path: imgPath };
      }),
    );
  }
  // generate_image persists only its first image's pixels; the rest exist
  // only on disk, so preview them from their files. Skip silently if a file
  // was moved or deleted since.
  const extraPaths = toolName === "generate_image" ? imgPaths.slice(blockIndex) : [];
  for (const extraPath of extraPaths) {
    const mediaType = IMAGE_MEDIA_TYPES[path.extname(extraPath).toLowerCase()];
    if (!mediaType) continue;
    jobs.push(
      limit(async () => {
        const raw = await readFileBounded(extraPath).catch(() => null);
        if (!raw) return null;
        const preview = await cachedPreview({ raw });
        return { src: `data:${mediaType};base64,${preview}`, path: extraPath };
      }),
    );
  }
  return Promise.all(jobs).then((rows) => rows.filter((row): row is ToolImage => row !== null));
}

interface HistoryRequest {
  limit: number;
  goal?: boolean;
  before?: number;
}

export function historyRequest(query: URLSearchParams): HistoryRequest | undefined | null {
  if (!query.has("limit") && !query.has("before")) return undefined;
  const limit = Number(query.get("limit"));
  const before = query.has("before") ? Number(query.get("before")) : undefined;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) return null;
  if (before !== undefined && (!Number.isSafeInteger(before) || before < 1)) return null;
  return { limit, before };
}

export function handleHistoryRoutes(
  ctx: SessionRouteContext,
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: string,
  method: string,
): boolean {
  if (method === "GET" && (url === "/history" || url.startsWith("/history?"))) {
    const request = historyRequest(new URLSearchParams(url.slice("/history".length)));
    if (request === null) {
      json(res, 400, { error: "invalid history page" });
      return true;
    }
    void buildHistoryPage(
      ctx.session,
      request && ctx.goal ? { ...request, goal: true } : request,
      ctx.running,
      ctx.shell.live(),
      ctx.unsavedResults,
    ).then(
      (page) => {
        if (!res.destroyed) json(res, 200, page);
      },
      (error: unknown) => json(res, 500, { error: String(error) }),
    );
    return true;
  }

  return false;
}

/** What a transcript is rebuilt from: a live session, or a saved one read without starting it. */
export type HistorySource = Pick<
  AgentSession,
  | "loadCustomCommands"
  | "getMessages"
  | "getKenTurns"
  | "getAutopilotMarkers"
  | "getAppMarkers"
  | "getMessageTime"
> &
  Partial<Pick<AgentSession, "getDisplayHistory" | "listSubAgents">>;

/** Results of calls that ended while others in their step still run, by call id. */
export type UnsavedResults = ReadonlyMap<string, Pick<ToolResult, "content" | "isError">>;

/** A call's result as its end event told it, shaped like the one saved later. */
export function endedCallResult(event: {
  readonly result: string;
  readonly isError: boolean;
  readonly details?: unknown;
}): Pick<ToolResult, "content" | "isError"> {
  const { result, isError } = event;
  const previews = (event.details as { imagePreviews?: unknown } | undefined)?.imagePreviews;
  if (!Array.isArray(previews) || previews.length === 0) return { content: result, isError };
  const images = (previews as Array<{ base64: string; mediaType: string }>).map(
    ({ base64, mediaType }): ImageContent => ({ type: "image", mediaType, data: base64 }),
  );
  return { content: [{ type: "text", text: result }, ...images], isError };
}

/** A step's results are saved together once its last call ends: add the ones already in. */
function withUnsavedResults(messages: Message[], unsaved: UnsavedResults): Message[] {
  if (unsaved.size === 0) return messages;
  const open = new Set<string>();
  for (const msg of messages) {
    if (msg.role === "assistant" && typeof msg.content !== "string") {
      for (const c of msg.content) if (c.type === "tool_call") open.add(c.id);
    } else if (msg.role === "tool") {
      for (const tr of msg.content) open.delete(tr.toolCallId);
    }
  }
  const results = [...unsaved].flatMap(([toolCallId, result]): ToolResult[] =>
    open.has(toolCallId) ? [{ type: "tool_result", toolCallId, ...result }] : [],
  );
  return results.length > 0 ? [...messages, { role: "tool", content: results }] : messages;
}

function userBubble(msg: Extract<Message, { role: "user" }>) {
  const visibility = getHistoryMessageVisibility(msg);
  if (visibility === "hidden") return null;
  const restored = restoreUserRow(msg.content, msg.provenance);
  const { text, images, attachments } = restored;
  if (msg.provenance && (restored.autopilotInjected || restored.notification)) return null;
  if (!text.trim() && !images.length && !attachments.length) return null;
  const hook = msg.provenance ? null : detectHookKind(text);
  const compacted =
    visibility === "summary" ||
    (!msg.provenance && !hook && text.startsWith("[Previous conversation summary]"));
  return { restored, hook, compacted };
}

// Count from the beginning so new live messages cannot shift an older page's cursor.
function pageStart(messages: readonly Message[], end: number, limit: number): number {
  let start = 0;
  for (let i = end - 1; i >= 0; i--) {
    const msg = messages[i]!;
    if (msg.role !== "user") continue;
    const bubble = userBubble(msg);
    if (!bubble || bubble.hook || bubble.compacted) continue;
    if (limit === 0) return start;
    if (--limit === 0) start = i;
  }
  return 0;
}

// A Goal's header needs earlier outcomes, not the media and text of every old turn.
function earlierGoalWorkers(
  messages: readonly Message[],
  end: number,
  workers: readonly TrackedWorker[],
  outcomes: ReadonlyMap<string, WorkerOutcome>,
) {
  const calls = new Map<string, Parameters<typeof restoredWorkerRows>[0]>();
  const results = new Map<string, ToolResult>();
  for (let i = 0; i < end; i++) {
    const msg = messages[i]!;
    if (msg.role === "assistant" && typeof msg.content !== "string") {
      for (const c of msg.content) {
        if (
          c.type === "tool_call" &&
          (c.name === "subagent" || c.name === "spawn_agent") &&
          getHistoryMessageVisibility(msg) !== "hidden"
        )
          calls.set(c.id, c);
      }
    } else if (msg.role === "tool") {
      for (const result of msg.content) {
        if (calls.has(result.toolCallId)) results.set(result.toolCallId, result);
      }
    }
  }
  const phases: NonNullable<HistoryPage<unknown>["earlierWorkers"]> = [];
  for (const call of calls.values()) {
    const result = results.get(call.id);
    const saved = result ? { content: result.content, isError: !!result.isError } : null;
    for (const { id, status, worker } of restoredWorkerRows(
      call,
      saved,
      false,
      workers,
      outcomes,
    )) {
      const state = worker?.state ?? status;
      const failed =
        state === "failed" ||
        state === "interrupted" ||
        state === "error" ||
        ((state === "closed" || state === "reaped") && worker?.error);
      phases.push({
        key: id,
        phase: state === "running" || state === "starting" ? "working" : failed ? "failed" : "done",
      });
    }
  }
  return phases;
}

export async function buildHistory(
  source: HistorySource,
  running = false,
  shells: readonly LiveShellRun[] = [],
  unsavedResults: UnsavedResults = new Map(),
): Promise<HistoryEntryForWire[]> {
  return (await buildHistoryPage(source, undefined, running, shells, unsavedResults)).history;
}

export async function buildHistoryPage(
  source: HistorySource,
  request: HistoryRequest | undefined,
  /** The session is mid-run: a call with no result yet is still running, not finished. */
  running = false,
  /** Read before the call: one that ends meanwhile is saved, and isn't shown twice. */
  shells: readonly LiveShellRun[] = [],
  unsavedResults: UnsavedResults = new Map(),
): Promise<HistoryPage<HistoryEntryForWire>> {
  // Copied before the first await: saving the step clears them.
  const unsaved = new Map(unsavedResults);
  const commandCandidates = [...PROMPT_COMMANDS, ...(await source.loadCustomCommands())];
  const transcript = (await source.getDisplayHistory?.()) ?? source;
  const all = withUnsavedResults(transcript.getMessages(), unsaved).filter(
    (m) => m.role !== "system",
  );
  const end = request?.before ?? all.length;
  if (end > all.length) throw new Error("History changed while loading earlier turns");
  const start = request ? pageStart(all, end, request.limit) : 0;
  const messages = start || end !== all.length ? all.slice(start, end) : all;
  const onPage = (count: number) => (start === 0 || count > start) && count <= end;
  if (request?.before !== undefined) {
    running = false;
    shells = [];
  }
  const workers = source.listSubAgents?.() ?? [];
  const outcomes = workerOutcomes(transcript.getAppMarkers());

  // An Ideal hook is injected immediately after the assistant's candidate
  // no-tool response. That response is review scratch, not a user-visible
  // final answer. Live SSE drops it when the hook event arrives; mark the
  // same assistant message here so resumed history stays identical.
  const hiddenIdealDrafts = new Set<Message>();
  for (let i = 0; i < messages.length - 1; i++) {
    const draft = messages[i];
    const hookPrompt = messages[i + 1];
    if (draft?.role !== "assistant" || hookPrompt?.role !== "user") continue;
    const restored = restoreUserRow(hookPrompt.content);
    if (detectHookKind(restored.text) === "ideal") hiddenIdealDrafts.add(draft);
  }

  // Pre-index tool results by toolCallId so we can pair tool calls with
  // their results (for sub-agent status + image extraction).
  const toolResultMap = new Map<string, { content: ToolResultContent; isError: boolean }>();
  // Tool name per call, so restore only trusts generate_image's own text
  // when it reads extra images from disk (an MCP server could fake it).
  const questionsById = new Map<string, unknown>();
  const toolNameById = new Map<string, string>();
  for (const msg of messages) {
    if (msg.role === "assistant" && typeof msg.content !== "string") {
      for (const c of msg.content) {
        if (c.type !== "tool_call") continue;
        toolNameById.set(c.id, c.name);
        if (c.name === "ask_user") questionsById.set(c.id, c.args?.questions);
      }
    }
    if (msg.role !== "tool") continue;
    for (const tr of msg.content) {
      toolResultMap.set(tr.toolCallId, {
        content: tr.content,
        isError: tr.isError ?? false,
      });
    }
  }

  // Start every image preview now, a few at a time; the replay below
  // awaits each in transcript order, so the rows come out as before.
  const limit = createLimiter(PREVIEW_CONCURRENCY);
  const imagesByResult = new Map<object, Promise<ToolImage[]>>();
  for (const msg of messages) {
    if (msg.role !== "tool" || getHistoryMessageVisibility(msg) === "hidden") continue;
    for (const tr of msg.content) {
      const images = toolResultImages(tr, toolNameById.get(tr.toolCallId), limit);
      if (!images) continue;
      // Awaited in the replay; this only keeps an early failure from going unhandled.
      images.catch(() => {});
      imagesByResult.set(tr, images);
    }
  }

  const history: HistoryEntryForWire[] = [];

  // Ken (mentor) turns to interleave: group by the non-system message count
  // they were recorded after, so each lands right after that message. A
  // turn becomes two wire rows: the `@Ken` question (user) + Ken's reply
  // (assistant), both flagged `ken` so the webview tints them.
  // Deduped; stale anchors are clamped to the last message (Ken turns
  // carry real conversation, so they render at the end instead of
  // vanishing).
  const kenByCount = new Map<number, KenTurnPayload[]>();
  for (const turn of normalizeKenTurnsForHistory(transcript.getKenTurns(), all.length)) {
    if (!onPage(turn.afterMessageCount)) continue;
    const list = kenByCount.get(turn.afterMessageCount) ?? [];
    list.push(turn);
    kenByCount.set(turn.afterMessageCount, list);
  }
  const flushKen = (count: number): void => {
    const turns = kenByCount.get(count);
    if (!turns) return;
    kenByCount.delete(count);
    for (const turn of turns) {
      history.push({
        role: "user",
        text: `@Ken ${turn.question}`,
        ken: true,
        ...(turn.source ? { kenSource: turn.source } : {}),
      });
      history.push({
        role: "assistant",
        text: turn.reply,
        ken: true,
        ...(turn.source ? { kenSource: turn.source } : {}),
      });
    }
  };

  // Autopilot verdict markers to interleave, same anchor scheme as Ken
  // turns — each becomes a single assistant row the webview renders
  // exactly like the live `autopilot` item (never a raw verdict string).
  // Normalization pulls anchors left over from an unrebased compaction
  // back to where the marker was actually written, so stale all-clear
  // bubbles no longer bunch at the bottom of a reopened session.
  const restoredMessageCount = all.length;
  const autopilotByCount = new Map<
    number,
    ReturnType<typeof normalizeAutopilotMarkersForHistory>
  >();
  for (const marker of normalizeAutopilotMarkersForHistory(
    transcript.getAutopilotMarkers(),
    restoredMessageCount,
  )) {
    if (!onPage(marker.afterMessageCount)) continue;
    const list = autopilotByCount.get(marker.afterMessageCount) ?? [];
    list.push(marker);
    autopilotByCount.set(marker.afterMessageCount, list);
  }
  const flushAutopilot = (count: number): void => {
    const markers = autopilotByCount.get(count);
    if (!markers) return;
    autopilotByCount.delete(count);
    for (const marker of markers) {
      history.push({
        role: "assistant",
        text: "",
        autopilot: {
          phase: marker.phase,
          ...(marker.reason !== undefined ? { reason: marker.reason } : {}),
          ...(marker.body !== undefined ? { body: marker.body } : {}),
          copySeed: marker.copySeed,
        },
      });
    }
  };

  // App transcript markers (plan banner / task header / error rows /
  // user-bubble hints), same anchor scheme. user_hint markers don't
  // become rows — they decorate the user row at their anchor instead.
  const appMarkersByCount = new Map<number, AppMarkerPayload[]>();
  const userHintByCount = new Map<number, Record<string, unknown>>();
  // Compaction-count markers pair with compacted summary rows in file
  // order (FIFO), not by anchor — the summary user message is what
  // positions the notice.
  const compactionCounts: Array<{ originalCount: number; newCount: number }> = [];
  for (const marker of normalizeAppMarkersForHistory(
    transcript.getAppMarkers(),
    restoredMessageCount,
  )) {
    if (marker.kind !== "compaction" && !onPage(marker.afterMessageCount)) continue;
    if (marker.kind === "user_hint") {
      userHintByCount.set(marker.afterMessageCount, marker.data);
      continue;
    }
    if (marker.kind === "compaction") {
      const d = marker.data;
      if (typeof d.originalCount === "number" && typeof d.newCount === "number") {
        compactionCounts.push({ originalCount: d.originalCount, newCount: d.newCount });
      }
      continue;
    }
    const list = appMarkersByCount.get(marker.afterMessageCount) ?? [];
    list.push(marker);
    appMarkersByCount.set(marker.afterMessageCount, list);
  }
  const flushAppMarkers = (count: number): void => {
    const markers = appMarkersByCount.get(count);
    if (!markers) return;
    appMarkersByCount.delete(count);
    for (const marker of markers) {
      const d = marker.data;
      if (marker.kind === "run_timing" || marker.kind === "completed_reply") {
        const wait = d.questionWaitMs;
        if (turnLastTools?.tools && typeof wait === "number" && Number.isFinite(wait) && wait > 0) {
          turnLastTools.tools.questionWaitMs = wait;
        }
      } else if (marker.kind === "plan") {
        history.push({
          role: "assistant",
          text: "",
          plan: { reason: typeof d.reason === "string" ? d.reason : "" },
        });
      } else if (marker.kind === "task") {
        history.push({
          role: "assistant",
          text: "",
          task: { title: typeof d.title === "string" ? d.title : "" },
        });
      } else if (marker.kind === "security" && typeof d.rule === "string") {
        history.push({
          role: "assistant",
          text: "",
          security: { rule: d.rule, target: typeof d.target === "string" ? d.target : "" },
        });
      } else if (
        marker.kind === "turn_review" &&
        typeof d.runId === "string" &&
        typeof d.conversationId === "string" &&
        typeof d.count === "number" &&
        Number.isSafeInteger(d.count) &&
        d.count >= 0
      ) {
        history.push({
          role: "assistant",
          text: "",
          turnReview: {
            runId: d.runId,
            conversationId: d.conversationId,
            count: d.count,
            uncertain: d.uncertain !== false,
            ...(typeof d.omitted === "string" ? { omitted: d.omitted } : {}),
          },
        });
      } else if (marker.kind === "pr_card") {
        const ref = typeof d.url === "string" ? prRefFromUrl(d.url) : null;
        const after = d.after === "ship" || d.after === "changes" ? d.after : undefined;
        if (ref)
          history.push({
            role: "assistant",
            text: "",
            prCard: {
              ...ref,
              ...(after ? { after } : {}),
              ...(d.afterReply === true ? { afterReply: true } : {}),
            },
          });
      } else if (marker.kind === "run_stopped") {
        history.push({
          role: "assistant",
          text: "",
          stopped: { source: typeof d.source === "string" ? d.source : null },
        });
      } else if (
        marker.kind === "model_switch" &&
        typeof d.from === "string" &&
        typeof d.to === "string"
      ) {
        history.push({ role: "assistant", text: "", modelSwitch: { from: d.from, to: d.to } });
      } else if (marker.kind === "checkout" && typeof d.text === "string") {
        history.push({ role: "assistant", text: "", checkoutNotice: d.text });
      } else if (marker.kind === "error" && typeof d.headline === "string") {
        const error = restoreAppErrorPayload(d);
        if (error) history.push({ role: "assistant", text: "", error });
      } else if (marker.kind === "shell" && typeof d.command === "string") {
        history.push({
          role: "assistant",
          text: "",
          shell: {
            runId: typeof d.runId === "string" ? d.runId : "",
            command: d.command,
            cwd: typeof d.cwd === "string" ? d.cwd : "",
            exitCode: typeof d.exitCode === "number" ? d.exitCode : null,
            durationMs: typeof d.durationMs === "number" ? d.durationMs : 0,
            cancelled: d.cancelled === true,
            output: typeof d.output === "string" ? d.output : "",
            truncated: d.truncated === true,
            ...(typeof d.error === "string" ? { error: d.error } : {}),
          },
        });
      } else if (marker.kind === "interrupted_run") {
        // Rendered as an error row: the run's tools already changed the
        // repo, so the user needs to see it and decide what to do. We
        // never replay it — that would duplicate those changes.
        history.push({
          role: "assistant",
          text: "",
          error: {
            scope: "interrupted_run",
            headline: "A run was interrupted",
            message:
              "GG Coder stopped mid-run, so this turn is incomplete. Any files its tools already changed are still on disk.",
            guidance: "Review the working tree, then re-send the request if you still want it.",
          },
        });
      }
    }
  };
  let nonSystemCount = 0;
  // The turn so far, for its last tool block's "Worked for …": from the
  // user's message to the turn's last row.
  let turnStartAt: number | undefined;
  let turnLastAt: number | undefined;
  let turnLastTools: HistoryEntryForWire | null = null;
  const closeTurn = (): void => {
    if (turnLastTools?.tools && turnStartAt !== undefined && turnLastAt !== undefined)
      turnLastTools.tools.turnMs = Math.max(0, turnLastAt - turnStartAt);
    turnLastTools = null;
    turnStartAt = undefined;
    turnLastAt = undefined;
  };
  // Turns/markers recorded before any build message (anchor 0) render at
  // the top.
  flushKen(0);
  flushAutopilot(0);
  flushAppMarkers(0);

  // A missing ancestor leaves one summary standing in for several old compactions.
  let nextCount = 0;
  if (compactionCounts.length) {
    let summaries = 0;
    for (const [index, message] of all.entries()) {
      if (message.role !== "user" || getHistoryMessageVisibility(message) !== "summary") continue;
      summaries++;
      if (index < start) nextCount++;
    }
    nextCount += Math.max(0, compactionCounts.length - summaries);
  }
  await replayMessagesInOrder(
    messages,
    async (msg, count) => {
      nonSystemCount = start + count;
      if (msg.role !== "user" && getHistoryMessageVisibility(msg) === "hidden") return;
      if (msg.role !== "user") turnLastAt = source.getMessageTime(msg) ?? turnLastAt;

      if (msg.role === "tool") {
        // Tool result messages: check for ImageContent blocks (screenshots,
        // generated images) and emit a toolImages entry.
        for (const tr of msg.content) {
          const pending = imagesByResult.get(tr);
          const toolImages = pending ? await pending : [];
          if (toolImages.length > 0) {
            history.push({
              role: "assistant",
              text: "",
              toolImages,
            });
          }
          const toolName = toolNameById.get(tr.toolCallId);
          if (toolName === "ask_user" && !tr.isError) {
            const ask = restoredAskAnswer(
              tr.toolCallId,
              questionsById.get(tr.toolCallId),
              resultTexts(tr.content).join("\n"),
            );
            if (ask) history.push({ role: "assistant", text: "", ask });
          }
          const toolVideos = await toolResultVideos(tr.content, toolName);
          if (toolVideos.length > 0) history.push({ role: "assistant", text: "", toolVideos });
          const proof = await toolResultProof(tr.content, toolName);
          if (proof) history.push({ role: "assistant", text: "", proof });
        }
        return;
      }

      // User or assistant message — text/hook/command/compacted extraction,
      // plus sub-agent group detection for assistant tool_calls.
      if (msg.role === "user") {
        // Rebuild the live bubble: strip the steering wrapper, drop
        // attachment/file notes the model saw but the bubble never showed.
        const bubble = userBubble(msg);
        if (!bubble) return;
        const { restored, hook, compacted } = bubble;
        const text = restored.text;
        const hint = userHintByCount.get(nonSystemCount);
        // The typed invocation persisted alongside the prompt is
        // authoritative. Reversing the expanded body only works while the
        // template is byte-identical, and templates drift (edited
        // `.gg/commands/*.md`, reworded built-ins, app-vs-CLI phrasing) —
        // after which the resumed session dumped the raw multi-KB body
        // instead of the `/name` chip. Older sessions have no hint, so the
        // body match stays as the fallback.
        const command =
          !hook && !compacted
            ? resolveRestoredCommand(
                typeof hint?.command === "string" ? hint.command : null,
                text,
                commandCandidates,
              )
            : null;
        const prAnswer = parsePrAnswer(hint?.prAnswer);
        const play = parsePlayBubble(hint);
        const at = source.getMessageTime(msg);
        if (!hook && !compacted) {
          closeTurn();
          turnStartAt = at;
        }
        history.push({
          role: "user",
          text: compacted ? "[Previous conversation summary]" : (command ?? text),
          ...(at !== undefined && !compacted ? { at } : {}),
          images: restored.images,
          ...(restored.attachments.length > 0 ? { attachments: restored.attachments } : {}),
          hook,
          command: command !== null,
          compacted,
          ...(compacted && nextCount < compactionCounts.length
            ? { compactionCounts: compactionCounts[nextCount++] }
            : {}),
          ...(hint?.kenSent === true ? { kenSent: true } : {}),
          ...(Array.isArray(hint?.enhancements) ? { enhancements: hint.enhancements } : {}),
          ...(prAnswer ? { prAnswer } : {}),
          ...(play ? { play } : {}),
        });
        // Live showed the video-capability warning right after the bubble.
        if (restored.videoWarning) {
          history.push({ role: "assistant", text: "", infoKind: "video_warning" });
        }
      } else if (!hiddenIdealDrafts.has(msg)) {
        // Assistant: one wire row per persisted text block — live streaming
        // splits bubbles at server_tool_call boundaries, and the persisted
        // content keeps those blocks separate. Ideal-review candidate drafts
        // are intentionally omitted to match the live pre-final hook flow.
        const at = source.getMessageTime(msg);
        const blocks = restoreAssistantTexts(msg.content);
        const sourceMarker = appMarkersByCount
          .get(nonSystemCount)
          ?.find((m) => m.kind === "completed_reply")?.data;
        for (const [index, blockText] of blocks.entries()) {
          history.push({
            role: "assistant",
            text: blockText,
            ...(index === blocks.length - 1 &&
            typeof sourceMarker?.conversationId === "string" &&
            typeof sourceMarker.runId === "string"
              ? {
                  completedReply: {
                    conversationId: sourceMarker.conversationId,
                    runId: sourceMarker.runId,
                  },
                }
              : {}),
            ...(at !== undefined ? { at } : {}),
            images: [],
            hook: null,
            command: false,
            compacted: false,
          });
        }
      }

      // Assistant tool_call blocks: tool blocks, then sub-agent delegations.
      if (msg.role === "assistant" && typeof msg.content !== "string") {
        // Every other call joins the tool block the chat ended on, or starts
        // one after text or any other row (as live).
        const at = source.getMessageTime(msg);
        const calls: HistoryToolCall[] = [];
        for (const c of msg.content) {
          if (c.type !== "tool_call" || OWN_ROW_TOOLS.has(c.name)) continue;
          const result = toolResultMap.get(c.id);
          calls.push({
            id: c.id,
            name: c.name,
            args: slimToolArgs(c.args ?? {}),
            isError: result?.isError ?? false,
            ...(result ? { result: toolResultText(result.content) } : {}),
            ...(at !== undefined ? { at } : {}),
            ...(!result && running ? { running: true as const } : {}),
          });
        }
        if (calls.length > 0) {
          const last = history[history.length - 1];
          if (last?.tools && last === turnLastTools) last.tools.calls.push(...calls);
          else {
            const entry: HistoryEntryForWire = { role: "assistant", text: "", tools: { calls } };
            history.push(entry);
            turnLastTools = entry;
          }
        }
        // Its image isn't saved yet, so the live placeholder stands in for it.
        for (const c of msg.content) {
          if (c.type !== "tool_call" || c.name !== "generate_image") continue;
          if (!running || toolResultMap.has(c.id)) continue;
          history.push({
            role: "assistant",
            text: "",
            generatingImage: {
              toolCallId: c.id,
              prompt: typeof c.args?.prompt === "string" ? c.args.prompt : "generating image…",
              gif: typeof c.args?.gif === "object" && c.args.gif !== null,
              startedAt: at ?? turnLastAt ?? Date.now(),
            },
          });
        }
        const subagentCalls = msg.content.filter(
          (
            c,
          ): c is typeof c & {
            type: "tool_call";
            id: string;
            name: string;
            args: Record<string, unknown>;
          } => c.type === "tool_call" && (c.name === "subagent" || c.name === "spawn_agent"),
        );
        if (subagentCalls.length > 0) {
          const agents = subagentCalls.flatMap((c) =>
            restoredWorkerRows(c, toolResultMap.get(c.id) ?? null, running, workers, outcomes),
          );
          if (agents.length > 0) {
            history.push({
              role: "assistant",
              text: "",
              subagentGroup: agents,
            });
          }
        }
      }
    },
    (count) => {
      // Markers flush after every physical message, including tools and
      // provenance-hidden runtime context.
      flushKen(start + count);
      flushAutopilot(start + count);
      flushAppMarkers(start + count);
    },
  );

  closeTurn();
  // Flush remaining Ken turns whose anchor is at/after the message count so
  // none are dropped. Autopilot/app markers beyond the restored message
  // count were already filtered above; any remaining marker here is valid.
  for (const count of [...kenByCount.keys()].sort((a, b) => a - b)) flushKen(count);
  for (const count of [...autopilotByCount.keys()].sort((a, b) => a - b)) flushAutopilot(count);
  for (const count of [...appMarkersByCount.keys()].sort((a, b) => a - b)) flushAppMarkers(count);

  for (const { runId, command, cwd, output, startedAt, outputEnd } of shells) {
    if (history.some((row) => row.shell?.runId === runId)) continue;
    history.push({
      role: "assistant",
      text: "",
      shell: {
        runId,
        command,
        cwd,
        exitCode: null,
        durationMs: 0,
        cancelled: false,
        output,
        truncated: false,
        running: { startedAt, outputEnd },
      },
    });
  }

  const page: HistoryPage<HistoryEntryForWire> = { history, ...(start ? { before: start } : {}) };
  if (start && request?.goal && request.before === undefined)
    page.earlierWorkers = earlierGoalWorkers(all, start, workers, outcomes);
  return page;
}

/** A Play message or reply recorded on a user bubble's hint, or null. */
export function parsePlayBubble(hint: Record<string, unknown> | undefined): PlayBubble | null {
  for (const [key, kind] of [
    ["playMessage", "message"],
    ["playReply", "reply"],
  ] as const) {
    const value = hint?.[key];
    if (typeof value === "object" && value !== null) {
      const { from, title, project, sessionPath } = value as Record<string, unknown>;
      if (typeof from === "string" && from) {
        return {
          kind,
          from,
          // A job's short title, and a reply's coder session (its Open work link).
          ...(typeof title === "string" && title.trim() ? { title: title.trim() } : {}),
          ...(typeof project === "string" && project ? { project } : {}),
          ...(typeof sessionPath === "string" && sessionPath ? { sessionPath } : {}),
        };
      }
    }
  }
  return null;
}
