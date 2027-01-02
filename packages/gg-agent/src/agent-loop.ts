import { ZodError, prettifyError } from "zod";
import {
  stream,
  usesOpenAIResponses,
  EventStream,
  GGAIError,
  ProviderConnection,
  ProviderError,
  IncompleteStreamError,
  ResponseStalledError,
  type Message,
  type ToolCall,
  type ToolResult,
  type ToolResultContent,
  type Usage,
  type ContentPart,
  type AssistantMessage,
  environmentSecrets,
  isHardBillingMessage,
  redactValue,
  type RedactionOptions,
  sliceHead,
  sliceTail,
} from "@kenkaiiii/gg-ai";
import type {
  AgentEvent,
  AgentOptions,
  AgentResult,
  AgentTool,
  ToolContext,
  ToolExecuteResult,
  StructuredToolResult,
} from "./types.js";
import { firstEventHedgeDelayMs, hedgedStream } from "./hedged-stream.js";
import { isLocalBackendUrl } from "./local-backend.js";
import { argumentHints, unknownToolMessage } from "./tool-call-hints.js";
import {
  clampOutputTokens,
  outputRouteKey,
  parseOutputTokenCeiling,
  rememberOutputCeiling,
} from "./output-ceiling.js";
import {
  StreamRuleMonitor,
  buildStreamRuleReminder,
  type StreamRuleMatch,
} from "./stream-rules.js";

const DEFAULT_MAX_TURNS = 300;
/** Per-tool cancellation ceiling; a tool may raise it via `timeoutMs`. */
export const DEFAULT_TOOL_TIMEOUT_MS = 300_000;

export function toolTimeoutMs(tool: AgentTool, parsed?: unknown): number {
  const base = tool.timeoutMs ?? DEFAULT_TOOL_TIMEOUT_MS;
  const extension = tool.timeoutExtension;
  if (!extension) return base;
  const extra = parsed === undefined ? extension.maxMs : extension.forArgs(parsed);
  return base + Math.max(0, Math.min(extra, extension.maxMs));
}

/**
 * Instant interrupt: once a steering message preempts a tool batch, an
 * interruptible tool that ignores its AbortSignal gets this long to settle
 * before the loop records it as interrupted and moves on without it.
 */
export const PREEMPT_GRACE_MS = 500;

/** Result text for a tool call cut short by a mid-run steering message. */
export const STEER_INTERRUPTED_TEXT = "Interrupted: the user sent a new message.";

/** True for a tool result the user's steering message cut short (with or without partial output). */
export function isSteerInterrupted(result: string): boolean {
  return result.startsWith(STEER_INTERRUPTED_TEXT);
}

/**
 * Atomic file mutators are never preempted: they finish so a write is never
 * left half-applied. Tools can override via `interruptible`.
 */
const ATOMIC_TOOL_NAMES = new Set(["edit", "write", "multi_edit", "apply_patch", "notebook_edit"]);

export function isInterruptibleTool(tool: AgentTool | undefined, name: string): boolean {
  if (tool?.interruptible !== undefined) return tool.interruptible;
  return !ATOMIC_TOOL_NAMES.has(name);
}

export function markSteerInterrupted(record: ToolExecutionRecord): ToolExecutionRecord {
  const content = record.content;
  let next: ToolResultContent;
  if (typeof content === "string") {
    next = content.trim()
      ? `${STEER_INTERRUPTED_TEXT}\nPartial output:\n${content}`
      : STEER_INTERRUPTED_TEXT;
  } else {
    next = [
      { type: "text" as const, text: `${STEER_INTERRUPTED_TEXT}\nPartial output:` },
      ...content,
    ];
  }
  return { toolCallId: record.toolCallId, content: next, isError: true };
}

let _toolRedaction: RedactionOptions | undefined;
/**
 * Tool output is redacted with the process's own credential values (exact
 * match) on top of the format-based detectors, so `cat .env` or `env` cannot
 * leak a real key even when it does not look like one. Computed once: the
 * environment's secrets do not change during a run.
 */
function toolRedactionOptions(): RedactionOptions {
  _toolRedaction ??= { secrets: environmentSecrets(process.env) };
  return _toolRedaction;
}

/**
 * Lightweight stream diagnostic callback. When set, the agent loop calls this
 * at every phase boundary with timing and state info. This lets the hosting
 * app (ggcoder, come-alive, etc.) log stall diagnostics without the agent
 * package needing fs/process dependencies.
 */
export type StreamDiagnosticFn = (phase: string, data?: Record<string, unknown>) => void;

/** Global diagnostic hook — set by the hosting app before calling agentLoop. */
let _diagFn: StreamDiagnosticFn | null = null;

/** Register a diagnostic callback for stream stall tracing. */
export function setStreamDiagnostic(fn: StreamDiagnosticFn | null): void {
  _diagFn = fn;
}

function diag(phase: string, data?: Record<string, unknown>): void {
  _diagFn?.(phase, data);
}

/**
 * Detect abort errors — user-initiated cancellation or AbortSignal.
 * These should be caught and handled gracefully, not re-thrown.
 */
export function isAbortError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  if (err.name === "AbortError") return true;
  const msg = err.message.toLowerCase();
  return msg.includes("aborted") || msg.includes("abort");
}

/**
 * Recursively delete keys whose value is `null`. Strict tool schemas make
 * providers emit explicit nulls for optional fields; Zod `.optional()` only
 * accepts an absent key, not `null`. Used as a fallback re-parse so genuine
 * nulls (`.nullable()` fields, MCP passthrough) are never touched.
 */
function stripNullArguments(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripNullArguments);
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (entry !== null) out[key] = stripNullArguments(entry);
    }
    return out;
  }
  return value;
}

/**
 * Detect context window overflow errors from LLM providers.
 *
 * Patterns drawn from observed errors across Anthropic, OpenAI, OpenAI Codex,
 * Bedrock, Ollama, and OpenAI-compatible Chinese providers (GLM, Kimi, MiniMax).
 */
export function isContextOverflow(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  // 402 is always credit/payment exhaustion — never a context overflow. Guards
  // against e.g. OpenRouter's 402 "requires more credits, or fewer max_tokens...
  // you requested up to N tokens" being misread as overflow and triggering
  // futile compaction retries.
  const overflowStatus = (err as Error & { statusCode?: unknown }).statusCode;
  if (overflowStatus === 402) return false;
  if (isBillingError(err)) return false;
  const msg = err.message.toLowerCase();

  // Explicit overflow wording from the provider always wins.
  if (
    msg.includes("prompt is too long") ||
    msg.includes("prompt too long") ||
    msg.includes("input is too long") ||
    msg.includes("context_length_exceeded") ||
    msg.includes("context_window_exceeded") ||
    msg.includes("maximum context length") ||
    msg.includes("exceeds model context window") ||
    msg.includes("exceeds the context window") ||
    msg.includes("content_too_large") ||
    msg.includes("request_too_large") ||
    msg.includes("reduce the length") ||
    msg.includes("please shorten")
  ) {
    return true;
  }

  // Throughput limits are not overflow. A tokens-per-minute 429 ("20000
  // tokens/min exceeded") satisfies the loose token+exceed heuristic below,
  // but compacting in response throws away context AND still fails — the quota
  // is per unit time, not per request. The loop must back off instead.
  const rateLimited =
    overflowStatus === 429 ||
    msg.includes("rate limit") ||
    msg.includes("rate_limit") ||
    msg.includes("too many requests");
  const perUnitTime =
    msg.includes("per min") ||
    msg.includes("/min") ||
    msg.includes("per minute") ||
    msg.includes("per hour") ||
    msg.includes("per day") ||
    msg.includes("tpm") ||
    msg.includes("rpm");
  if (rateLimited && perUnitTime) return false;

  // Loose fallback for providers that only say e.g. "token limit exceeded".
  return msg.includes("token") && msg.includes("exceed");
}

export interface ContextOverflowDetails {
  observedTokens?: number;
  observedLimit?: number;
}

function parseOverflowNumber(value: string): number {
  return Number(value.replace(/[,_\s]/g, ""));
}

/** Extract provider-reported token counts from common context overflow messages. */
export function extractContextOverflowDetails(err: unknown): ContextOverflowDetails {
  if (!(err instanceof Error)) return {};
  const text = err.message;
  const patterns: Array<{ regex: RegExp; tokensGroup: number; limitGroup: number }> = [
    // Anthropic/OpenAI-compatible: "203456 tokens > 200000 maximum"
    {
      regex: /([\d,_.\s]+)\s*tokens?\s*>\s*([\d,_.\s]+)\s*(?:maximum|max|limit)?/i,
      tokensGroup: 1,
      limitGroup: 2,
    },
    // OpenAI: "maximum context length is 128000 tokens ... resulted in 130000 tokens"
    {
      regex:
        /maximum context length is\s*([\d,_.\s]+)\s*tokens?[\s\S]*?resulted in\s*([\d,_.\s]+)\s*tokens?/i,
      tokensGroup: 2,
      limitGroup: 1,
    },
    // Generic: "130000 input tokens exceeds 128000 token limit"
    {
      regex:
        /([\d,_.\s]+)\s*(?:input\s*)?tokens?[\s\S]{0,80}?exceeds?[\s\S]{0,80}?([\d,_.\s]+)\s*(?:token\s*)?(?:limit|maximum|max)/i,
      tokensGroup: 1,
      limitGroup: 2,
    },
  ];

  for (const pattern of patterns) {
    const match = text.match(pattern.regex);
    if (!match) continue;
    const observedTokens = parseOverflowNumber(match[pattern.tokensGroup] ?? "");
    const observedLimit = parseOverflowNumber(match[pattern.limitGroup] ?? "");
    return {
      ...(Number.isFinite(observedTokens) && observedTokens > 0 ? { observedTokens } : {}),
      ...(Number.isFinite(observedLimit) && observedLimit > 0 ? { observedLimit } : {}),
    };
  }

  return {};
}

/**
 * Detect billing/quota errors — these should NOT be retried.
 * GLM returns HTTP 429 with "Insufficient balance" for quota exhaustion.
 */
export function isBillingError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  // HTTP 402 (Payment Required) is always a hard credit/payment stop across our
  // provider set (DeepSeek, OpenRouter, ...). Never retriable.
  const statusCode = (err as Error & { statusCode?: unknown }).statusCode;
  if (statusCode === 402) return true;
  // Shared marker list (single source of truth in @kenkaiiii/gg-ai) so the
  // provider boundary and this classifier can't drift apart.
  return isHardBillingMessage(err.message);
}

/**
 * Detect subscription/plan usage-window exhaustion (e.g. an Anthropic OAuth
 * plan running out of usage). Unlike a transient per-minute 429, this does NOT
 * clear with a quick retry — the user must wait for the window to reset — so the
 * loop surfaces it immediately instead of retrying for minutes. Matches the
 * canonical message gg-ai stamps onto the provider error.
 */
export function isUsageLimitError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return /usage limit reached/i.test(err.message);
}

/**
 * Read a provider-stated reset time off the error and convert it to a delay in
 * milliseconds from now. Providers like Gemini return a short `retryDelay` for a
 * transient per-minute throttle, which gg-ai stamps onto the ProviderError as
 * `resetsAt` (unix seconds). Returns undefined when absent or already elapsed.
 */
export function serverResetDelayMs(err: unknown): number | undefined {
  if (!(err instanceof Error)) return undefined;
  const resetsAt = (err as Error & { resetsAt?: unknown }).resetsAt;
  if (typeof resetsAt !== "number" || !Number.isFinite(resetsAt)) return undefined;
  const delayMs = resetsAt * 1000 - Date.now();
  return delayMs > 0 ? delayMs : undefined;
}

/**
 * Detect overloaded/rate-limit errors from LLM providers.
 * HTTP 429 (rate limit) or 529/503 (overloaded).
 * Excludes billing/quota errors which won't resolve with a retry.
 */
/**
 * Detect tool pairing errors — orphaned tool_use or tool_result blocks.
 * These are 400 errors that can be recovered by repairing the message history.
 */
export function isToolPairingError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const msg = err.message.toLowerCase();
  return (
    (msg.includes("tool_use") && msg.includes("tool_result")) ||
    msg.includes("unexpected `tool_use_id`") ||
    msg.includes("tool_use ids found without") ||
    // Moonshot/OpenAI-compatible: "tool call id <id> is not found"
    (msg.includes("tool call id") && msg.includes("is not found"))
  );
}

/**
 * Detect Anthropic's thinking-block integrity errors. These 400s fire when a
 * signed `thinking`/`redacted_thinking` block in the latest assistant message
 * can't be validated — typically a partial/invalid signature from an
 * interrupted stream, or a block whose position shifted. Recoverable once by
 * stripping thinking blocks from the message history and re-sending.
 */
export function isThinkingBlockError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const msg = err.message.toLowerCase();
  if (!msg.includes("thinking")) return false;
  return (
    msg.includes("cannot be modified") ||
    msg.includes("must remain as they were") ||
    (msg.includes("signature") && msg.includes("invalid")) ||
    // "Expected `thinking` or `redacted_thinking`, but found `text`"
    (msg.includes("expected") && msg.includes("but found"))
  );
}

/**
 * Distinguish rate-limit (HTTP 429), server-side overload (HTTP 529), and
 * transient provider 5xx/API failures. Returns null for errors that should not
 * enter the retry bucket. All kinds use the same backoff schedule, but the UI
 * shows different copy and the log line records the true cause.
 */
export function classifyOverload(
  err: unknown,
): "rate_limit" | "overloaded" | "provider_error" | null {
  if (!(err instanceof Error) || err instanceof IncompleteStreamError) return null;
  if (isBillingError(err)) return null;
  // Usage-window exhaustion is not retriable — keep it out of the backoff bucket.
  if (isUsageLimitError(err)) return null;
  const msg = err.message.toLowerCase();
  const errorWithStatus = err as Error & { statusCode?: unknown };
  const statusCode =
    typeof errorWithStatus.statusCode === "number" ? errorWithStatus.statusCode : undefined;
  // 402 is billing/credits — never retry, never treat as overload.
  if (statusCode === 402) return null;
  if (
    statusCode === 429 ||
    msg.includes("rate_limit") ||
    msg.includes("rate limit") ||
    msg.includes("too many requests") ||
    msg.includes("429")
  ) {
    return "rate_limit";
  }
  if (statusCode === 529 || msg.includes("overloaded") || msg.includes("529")) {
    return "overloaded";
  }
  if (
    statusCode === 500 ||
    statusCode === 502 ||
    statusCode === 503 ||
    statusCode === 504 ||
    statusCode === 507 ||
    // Cloudflare edge errors (origin unreachable, timed out). api.anthropic.com
    // returned a 520 HTML page mid-run in the 2026-10-09 arena; it is transient.
    (statusCode !== undefined && statusCode >= 520 && statusCode <= 524) ||
    msg.includes("api_error") ||
    msg.includes("server_error") ||
    msg.includes("internal server error") ||
    msg.includes("bad gateway") ||
    msg.includes("service unavailable") ||
    msg.includes("gateway timeout") ||
    msg.includes("exceeded request buffer limit while retrying upstream")
  ) {
    return "provider_error";
  }
  return null;
}

/**
 * Detect malformed-stream errors — the SDK's SSE decoder threw a JSON parse
 * error mid-stream, typically because a chunk was truncated or corrupted by
 * an intermediary (CDN, proxy).  Same class of transport failure as a stall:
 * replaying the request — and ideally flipping to non-streaming — recovers.
 */
export function isMalformedStream(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  if (err.name === "SyntaxError") return true;
  const cause = (err as { cause?: unknown }).cause;
  if (cause instanceof Error && cause.name === "SyntaxError") return true;
  const msg = err.message;
  // V8 JSON.parse error messages: "Expected ... in JSON at position N"
  // and "Unexpected token ... in JSON at position N"
  return /\bin JSON at position \d+/i.test(msg);
}

/**
 * Timeouts that arrive with no errno and no undici code.
 *
 * Both the Anthropic and OpenAI SDKs throw `APIConnectionTimeoutError`, whose
 * only distinguishing feature is the message "Request timed out." — it sets no
 * `code`, no `status`, and leaves `name` at the default "Error". Matching has
 * to go on the message, so the patterns are deliberately request-scoped:
 * a bare /timeout/ would also swallow a tool that timed out or a config error
 * mentioning a timeout option, neither of which should replay the turn.
 *
 * `AbortSignal.timeout()` is the other source. It rejects with a DOMException
 * whose `code` is the numeric legacy constant (23) rather than a string, so it
 * is identifiable only by `name === "TimeoutError"`.
 */
const TIMEOUT_NAMES = new Set(["TimeoutError", "ConnectTimeoutError", "HeadersTimeoutError"]);
const TIMEOUT_MESSAGES = [
  /^request timed out\.?$/i,
  /\brequest to [\w .-]+ timed out\b/i,
  /\b(?:connection|socket|headers|stream) timed out\b/i,
];

function isBareTimeout(e: { name?: unknown; message?: unknown }): boolean {
  if (typeof e.name === "string" && TIMEOUT_NAMES.has(e.name)) return true;
  if (typeof e.message !== "string") return false;
  return TIMEOUT_MESSAGES.some((re) => re.test(e.message as string));
}

const TRANSPORT_CODES = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "ECONNABORTED",
  "ETIMEDOUT",
  "EPIPE",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "ENOTFOUND",
  "ERR_HTTP2_GOAWAY_SESSION",
  "ERR_HTTP2_INVALID_SESSION",
  "ERR_HTTP2_INVALID_STREAM",
  "ERR_HTTP2_SESSION_ERROR",
  "ERR_HTTP2_STREAM_ERROR",
  "ERR_STREAM_PREMATURE_CLOSE",
  "UND_ERR_SOCKET",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
  "UND_ERR_RESPONSE_STATUS_CODE",
  "UND_ERR_REQ_CONTENT_LENGTH_MISMATCH",
  "UND_ERR_RES_CONTENT_LENGTH_MISMATCH",
]);

// Only log known error codes: nested fetch errors can include credentials and URLs.
const NETWORK_DIAGNOSTIC_CODES = new Set([
  ...TRANSPORT_CODES,
  "EAI_AGAIN",
  "EMFILE",
  "ENFILE",
  "EADDRNOTAVAIL",
  "ENOBUFS",
  "UND_ERR_CLOSED",
  "UND_ERR_DESTROYED",
  "CERT_HAS_EXPIRED",
  "ERR_TLS_CERT_ALTNAME_INVALID",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
  "SELF_SIGNED_CERT_IN_CHAIN",
]);

function networkErrorCode(err: unknown): string | undefined {
  for (let depth = 0; depth < 8 && err && typeof err === "object"; depth++) {
    const { code, cause } = err as { code?: unknown; cause?: unknown };
    if (typeof code === "string" && NETWORK_DIAGNOSTIC_CODES.has(code)) return code;
    err = cause ?? (err instanceof AggregateError ? err.errors[0] : undefined);
  }
  return undefined;
}

/**
 * Detect socket-level transport failures — the remote peer (or an
 * intermediary) closed the TCP connection mid-stream before the response
 * finished.  Surfaces as `TypeError: terminated` from undici/fetch, or as
 * `ECONNRESET` / `socket hang up` / `UND_ERR_SOCKET` from the underlying
 * Node http layer.  Undici nests the real cause one or more levels deep,
 * so we walk the `.cause` chain.  Same recovery as a stall: replay the
 * request, optionally as non-streaming.
 */
export function isTransportFailure(err: unknown): boolean {
  if (err instanceof IncompleteStreamError) return true;
  const messages = [
    /^terminated$/i,
    /\bother side closed\b/i,
    /\bsocket hang up\b/i,
    /\bfetch failed\b/i,
    /\bbody timeout error\b/i,
    /\bsse stream disconnected\b/i,
    /\bfailed to reconnect sse stream\b/i,
  ];
  const seen = new Set<unknown>();
  let cur: unknown = err;
  while (cur && typeof cur === "object" && !seen.has(cur)) {
    seen.add(cur);
    const e = cur as {
      code?: unknown;
      message?: unknown;
      cause?: unknown;
      name?: unknown;
      status?: unknown;
    };
    if (typeof e.code === "string" && TRANSPORT_CODES.has(e.code)) return true;
    if (typeof e.message === "string") {
      for (const re of messages) if (re.test(e.message)) return true;
    }
    // A 4xx is a permanent client error: the request is malformed, unauthorised
    // or too large, and replaying it five times with backoff costs the user time
    // and money without any chance of succeeding. Timeout *shape* must not
    // override an explicit client-error status. 5xx and status-less timeouts
    // stay on the retry path.
    const clientError = typeof e.status === "number" && e.status >= 400 && e.status < 500;
    if (!clientError && isBareTimeout(e)) return true;
    cur = e.cause;
  }
  return false;
}

/**
 * Continuation injected when the host grants extra turns instead of letting the
 * run stop mid-task.
 *
 * Deliberately carries NO copy of the original request. An earlier version
 * echoed up to 600 chars of it, which was pure waste: the text was read out of
 * the very `messages` array being sent, so the model already had it verbatim.
 * Worse, after a compaction the first user message is the compaction summary,
 * so the "original request" echo would have quoted the summary back instead.
 * The instruction below is the only part that is not already in context.
 */
function turnBudgetContinuationPrompt(): string {
  return (
    "[You reached the turn limit for this segment but the work is not finished, " +
    "so you have been granted more turns. Before continuing, state in one or two " +
    "sentences what is already done and what remains, then keep going from there " +
    "\u2014 do not restart work that is already complete.]"
  );
}

/**
 * Promise-returning sleep that rejects with AbortError if `signal` fires.
 * Used by retry backoffs so ESC/Ctrl+C cancel immediately instead of having
 * to wait out the full delay (up to 30s per overload retry × 10 retries).
 */
function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(new DOMException("Aborted", "AbortError"));
  }
  return new Promise<void>((resolve, reject) => {
    let onAbort: (() => void) | null = null;
    const timer = setTimeout(() => {
      if (onAbort) signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

// ── Prompt-size scaling for the first-event watchdog ─────────────────────
// A remote provider must prefill the ENTIRE prompt before its first token, and
// prefill speed is finite: GLM's public transport measured ~3-5K tok/s
// uncached (213K-token prompt → 44-68s to first event, 2026-09-22 sidecar
// log). A fixed 45s budget below real prefill time turns every large-context
// turn into a false stall: abort + full re-prefill, multiplying the very
// latency it was meant to cap. The budget scales with prompt size (2× the
// observed worst-case slope) up to a ceiling, mirroring the local-backend
// exemption — aborting early only guarantees a cold retry.
const PREFILL_TIMEOUT_MS_PER_1K_TOKENS = 640; // 2× observed worst (~0.32ms/token)
const STREAM_FIRST_EVENT_TIMEOUT_MS = 45_000; // 45s base — Opus can think long before the first event
const STREAM_FIRST_EVENT_TIMEOUT_MAX_MS = 180_000;
const STREAM_FIRST_EVENT_TIMEOUT_SCALE_MIN_TOKENS = 20_000; // below this, 45s is plenty

/**
 * First-event timeout scaled to prompt size, or null when the fixed budget
 * already covers the prompt (small prompts keep the snappy 45s stall
 * detection). Only the plain remote path scales — local backends and
 * silent-reasoning providers carry their own larger budgets.
 */
export function scaledFirstEventTimeoutMs(promptTokens: number): number | null {
  if (promptTokens < STREAM_FIRST_EVENT_TIMEOUT_SCALE_MIN_TOKENS) return null;
  return Math.min(
    STREAM_FIRST_EVENT_TIMEOUT_MAX_MS,
    STREAM_FIRST_EVENT_TIMEOUT_MS + (promptTokens / 1000) * PREFILL_TIMEOUT_MS_PER_1K_TOKENS,
  );
}

// ── Prompt-cache health observability ───────────────────────────────────
// Compaction latency caps are set per provider from measured behavior, and
// the measurement that matters is the cache-hit ratio on large prompts: a
// provider whose implicit cache misses often behaves exactly like GLM's
// public transport (full re-prefill every turn) even if it advertises
// caching. Usage is normalized so inputTokens EXCLUDES cache hits (Anthropic
// convention — see extractOpenAIUsage), so the served-from-cache share of the
// prompt is cacheRead / (input + cacheRead + cacheWrite).
const CACHE_HEALTH_MIN_PROMPT_TOKENS = 40_000; // below this, misses are cheap
const CACHE_HEALTH_LOW_RATIO = 0.5; // less than half served from cache on a large prompt

export interface CacheHealth {
  /** Served-from-cache share of the prompt, or null when the prompt is too
   *  small for the ratio to matter or OpenAI Responses did not report reads. */
  ratio: number | null;
  promptTokens: number;
  cacheRead: number;
  low: boolean;
}

/** Per-turn prompt-cache health from normalized provider usage. */
export function assessCacheHealth(
  usage: Usage,
  route?: Pick<AgentOptions, "provider" | "baseUrl" | "accountId">,
): CacheHealth {
  const input = usage.inputTokens ?? 0;
  const cacheRead = usage.cacheRead ?? 0;
  const cacheWrite = usage.cacheWrite ?? 0;
  const promptTokens = input + cacheRead + cacheWrite;
  if (
    promptTokens < CACHE_HEALTH_MIN_PROMPT_TOKENS ||
    (usage.cacheRead == null && route && usesOpenAIResponses(route))
  ) {
    return { ratio: null, promptTokens, cacheRead, low: false };
  }
  const ratio = cacheRead / promptTokens;
  return {
    ratio,
    promptTokens,
    cacheRead,
    low: ratio < CACHE_HEALTH_LOW_RATIO,
  };
}

export function isTerminalTransportError(error: Error): boolean {
  return error instanceof GGAIError && error.source === "network";
}

// History already contains the preserved segments. Join them only for the caller.
function resumedReply(message: AssistantMessage, prefix: string): AssistantMessage {
  if (!prefix) return message;
  const { content } = message;
  if (typeof content === "string") return { ...message, content: prefix + content };
  const [first, ...rest] = content;
  return {
    ...message,
    content:
      first?.type === "text"
        ? [{ ...first, text: prefix + first.text }, ...rest]
        : [{ type: "text", text: prefix }, ...content],
  };
}

export async function* agentLoop(
  messages: Message[],
  options: AgentOptions,
): AsyncGenerator<AgentEvent, AgentResult> {
  const maxTurns = options.maxTurns ?? DEFAULT_MAX_TURNS;
  // Raised in place by a granted turn-budget extension. The while-condition and
  // the mid-task cut-off check both read this, never the base `maxTurns`.
  let effectiveMaxTurns = maxTurns;
  const maxTurnExtensions = Math.max(0, options.maxTurnExtensions ?? 2);
  let turnExtensions = 0;
  const maxContinuations = options.maxContinuations ?? 5;
  // Rebuilt each turn: hosts may push tools onto the live `options.tools`
  // array mid-run (background MCP connect, tool_search promotion) — the
  // provider already sees them next turn via the shared array reference, so
  // execution must resolve against the same up-to-date set.
  let toolMap = new Map<string, AgentTool>((options.tools ?? []).map((t) => [t.name, t]));

  const totalUsage: Usage = { inputTokens: 0, outputTokens: 0 };
  let latestProviderUsage: Usage | undefined;
  let usageAnchorIndex: number | undefined;
  // When `latestProviderUsage` arrived — its cached prefix is only provably
  // warm for a few minutes (gates the first-event hedge).
  let latestProviderUsageAt = 0;
  let turn = 0;
  // Set when a turn executes tools and completes but the turn budget is now
  // exhausted — the loop is about to stop mid-task. Drives the terminal
  // `max_turns` signal below so callers can distinguish a cut-off from a clean
  // finish (a silent stop otherwise looks like a truncated/empty result).
  let hitMaxTurns = false;
  let firstTurn = true;
  let consecutivePauses = 0;
  let toolPairingRepaired = false;
  let thinkingBlocksStripped = false;
  let overloadRetries = 0;
  let emptyResponseRetries = 0;
  let stallRetries = 0;
  let preservedText = "";
  const connection = options.providerConnection ?? new ProviderConnection();
  let connectionFailures = 0;
  let splitToolCallHintAdded = false;
  // Sticky across the stall retries of one logical turn: any attempt died while
  // a tool call's input was still open. Feeds the exhausted-retries error.
  let stalledInToolCall = false;
  // Sticky across the same retries: some attempt received provider events, so
  // the provider was reachable and the replies just never finished.
  let stalledAfterConnecting = false;
  let runawayToolcallRetries = 0;
  let overflowCompactionAttempts = 0;
  let toolResultTruncationAttempted = false;
  // Stream rules: per-run state (once-per-rule + global retry cap). Null when
  // the host configured none, so the hot path costs one null check per delta.
  const streamRuleMonitor =
    options.streamRules && options.streamRules.rules.length > 0
      ? new StreamRuleMonitor(options.streamRules)
      : null;
  const invalidToolArgumentCounts = new Map<string, number>();
  // A recoverable tool-argument fatal (empty args -- a provider stream
  // glitch, see executeSingleToolCall) gets exactly one bounded auto-continue
  // per agent run before it's surfaced as a real error. This mirrors what
  // manually sending another message already fixes in practice, so the user
  // doesn't have to do it by hand for a one-off upstream hiccup.
  let toolArgumentAutoContinueUsed = false;
  // Non-streaming fallback mode. After repeated stream stalls, flip to a
  // plain non-streaming request/response -- often survives broken SSE
  // connections (transient CDN / proxy issues) that streaming retries cannot.
  let useNonStreamingFallback = false;
  const MAX_OVERLOAD_RETRIES = 10;
  const MAX_EMPTY_RESPONSE_RETRIES = 2;
  const MAX_STALL_RETRIES = 5;
  const MAX_RUNAWAY_TOOLCALL_RETRIES = 2;
  const RUNAWAY_TOOLCALL_RETRY_DELAY_MS = 1_000;
  const MAX_OVERFLOW_COMPACTIONS = 2;
  // After this many streaming stalls in a row, switch to non-streaming mode
  // for the remaining stall retries. Keeps the first two retries fast (the
  // cheap "transient glitch" case) before paying for a full response round-trip.
  const STALL_RETRIES_BEFORE_NON_STREAMING = 2;
  const STALL_DELAY_MS = 1_000; // Brief pause before retry -- just enough to avoid tight loops
  // Minimum streamed text worth preserving across a transport-failure retry.
  // Below this, replaying the turn is cheaper than the extra history messages.
  const MIN_PARTIAL_PRESERVE_CHARS = 200;
  const PARTIAL_CONTINUATION_PROMPT =
    "[Your previous response was cut off by a connection failure. The text " +
    "above is what was already delivered to the user. Continue exactly from " +
    "where it stopped — do not repeat or restart it.]";
  const SPLIT_TOOL_CALL_PROMPT =
    "[Your previous response was cut off while you were still writing a tool " +
    "call's arguments. None of that call was applied. Do not resend it as " +
    "one large call: split the work into smaller pieces (e.g. a shorter " +
    "first version, then further edits, or one file per call).]";
  const addSplitToolCallHint = () => {
    if (splitToolCallHintAdded) return false;
    splitToolCallHintAdded = true;
    messages.push({
      role: "user",
      content: SPLIT_TOOL_CALL_PROMPT,
      provenance: { source: "runtime", kind: "continuation", visibility: "hidden" },
    });
    return true;
  };
  // Bounded auto-continue after the model hits its output-token limit
  // (stopReason "max_tokens" with no tool calls). The assistant partial is
  // already in history, so the continuation resumes exactly where the output
  // was clipped — no replay, no double-billing.
  const MAX_OUTPUT_CONTINUATIONS = 2;
  const MAX_TOKENS_CONTINUATION_PROMPT =
    "[Your previous response hit the output-token limit and was cut off. The " +
    "text above is what was already delivered to the user. Continue exactly " +
    "from where it stopped — do not repeat or restart it.]";
  let maxTokensContinuations = 0;
  // Reasoning alone can use the whole output limit. Replaying the same request
  // then tends to fail the same way, so its retries ask for less reasoning.
  const SHORTER_REASONING_PROMPT =
    "[Your previous response used its whole output limit on reasoning, so no " +
    "answer or tool call was delivered. Keep the reasoning short and go " +
    "straight to the next tool call or the answer.]";
  let reasoningHitLimit = false;
  // Non-streaming fallback usage, aggregated per session (see "stream_call").
  let providerCalls = 0;
  let nonStreamingCalls = 0;
  let warnedNonStreaming = false;
  // Prompt-cache health warns once per run — every turn still logs a
  // cache_health diag line, but the miss alert must not spam a long session.
  let warnedPromptCacheMiss = false;
  // A rejected output budget is worth exactly one retry: the ceiling the
  // provider named is applied to the replay, so a second failure means the
  // limit was not the problem and retrying again just burns the same tokens.
  const MAX_OUTPUT_CEILING_RETRIES = 1;
  let outputCeilingRetries = 0;
  const ceilingKey = outputRouteKey({
    provider: options.provider,
    model: options.model,
    baseUrl: options.baseUrl,
  });
  const OVERLOAD_BASE_DELAY_MS = 2_000;
  const OVERLOAD_MAX_DELAY_MS = 30_000;
  // (The 45s first-event base and its prompt-size scaling live at module scope
  // — see scaledFirstEventTimeoutMs.)
  // 90s of true API silence between events once streaming starts. This measures
  // only time the *API* was quiet -- the timer is armed after we finish yielding
  // each event downstream, so slow UI/consumer render time is excluded (see the
  // resetIdleTimer() call after the yield, below). 30s here previously caused
  // false aborts on large `write`/`edit` tool-call streams when the Ink UI lagged
  // tens of seconds behind. 90s matches Claude Code's default idle watchdog.
  const STREAM_IDLE_TIMEOUT_MS = 90_000; // 90s of API silence between events
  // While a tool call's input is still open (toolcall_delta seen, no
  // toolcall_done yet), silence is expected: without fine-grained tool
  // streaming Anthropic buffers and validates tool input server-side, so a
  // large `write`/`edit` arrives in bursts with multi-minute gaps. 90s here
  // killed healthy large edits mid-generation and every replay regenerated
  // the same edit and died the same way.
  const STREAM_TOOL_INPUT_IDLE_TIMEOUT_MS = 300_000; // 5min idle inside an open tool call
  // Anthropic models can pause 10-20s mid-stream while computing the next chunk
  // (e.g. generating tool call args for a large write).  10s was too aggressive
  // and caused false "stream stalled" errors, especially in plan mode.
  const STREAM_HARD_TIMEOUT_MS = 90_000; // 90s absolute cap before output starts
  // Once output events (text_delta) are actively streaming, extend the hard
  // timeout -- long responses (plan mode, detailed explanations) can legitimately
  // take 2-3+ minutes while events flow continuously.
  const STREAM_OUTPUT_HARD_TIMEOUT_MS = 300_000; // 5min hard cap once output is flowing
  // Reasoning models (MiMo) can pause 3-5 minutes between thinking and output
  // generation.  Once we've seen thinking events, extend timeouts significantly.
  // Adaptive-thinking Anthropic models stream no thinking text by default: a
  // thinking block opens and then the wire is silent until it closes. Big
  // planning turns were observed thinking silently for 3.5-4min and past 5min,
  // so 5min here aborted real work and replayed it from zero.
  const STREAM_THINKING_IDLE_TIMEOUT_MS = 600_000; // 10min idle after thinking
  // A live stream (deltas or SSE pings) is never idle, so this cap alone ends it.
  // A long think plus a big file write passes 15min; Claude Code's longest wait is 30min.
  const STREAM_THINKING_HARD_TIMEOUT_MS = 1_800_000; // 30min hard cap with thinking
  // Non-streaming mode has no per-event idle -- the entire response arrives in
  // one HTTP round-trip. Use a single generous hard cap instead. This matches
  // Claude Code's v2.1.110/111 behaviour: cap non-streaming retries so API
  // unreachability doesn't cause multi-minute hangs, but not so aggressively
  // that slow-but-healthy backends get killed.
  const NON_STREAMING_HARD_TIMEOUT_MS = 300_000; // 5min for full non-streaming response
  // A thinking turn replayed non-streaming must still fit silent thinking plus
  // the full visible output in one round-trip. Nothing arrives until it's done,
  // so a hung request can't be told apart from a slow one: keep this at 15min.
  const NON_STREAMING_THINKING_HARD_TIMEOUT_MS = 900_000;
  const nonStreamingHardTimeoutMs =
    options.thinking != null
      ? NON_STREAMING_THINKING_HARD_TIMEOUT_MS
      : NON_STREAMING_HARD_TIMEOUT_MS;
  // A stall retry is announced when the failed attempt already kept the user
  // waiting this long; quick transient blips stay silent.
  const VISIBLE_STALL_AFTER_MS = 60_000;
  // Some providers reason silently server-side and emit no reasoning deltas, so
  // their pre-output phase looks like dead air and never earns the dynamic
  // thinking timeout extension below. This is always true for Sakana Fugu and
  // for first-party OpenAI reasoning requests (the UI can show Thinking while
  // Chat Completions exposes no reasoning_content). Give those calls a
  // reasoning-sized budget before the first visible event. Without it, slower
  // accounts or network paths repeatedly trip the 45s first-event / 90s hard
  // caps even though the model is still working. Once output starts flowing,
  // the normal mid-stream timeout takes over.
  // xAI is in this set unconditionally: Grok 4.7 cannot disable reasoning, so
  // even a thinking-off turn reasons first, and whether reasoning summaries
  // stream while it does is not guaranteed on every route (the subscription
  // CLI proxy is undocumented). xAI asks clients to allow >=900s per request.
  const usesSilentReasoningBudget =
    options.provider === "sakana" ||
    options.provider === "xai" ||
    (options.provider === "openai" && options.thinking != null);
  // A local backend (llama.cpp, vLLM, Ollama, LM Studio) can prefill a large
  // prompt for minutes before its first token. Aborting there guarantees a
  // retry that prefills from cold again, so the first-event watchdog is off for
  // loopback hosts entirely — the 90s inter-event timer still arms as soon as
  // the first event lands, and the caller's abort signal is untouched.
  const localBackend = isLocalBackendUrl(options.baseUrl);
  const baseFirstEventTimeoutMs = localBackend
    ? Number.POSITIVE_INFINITY
    : usesSilentReasoningBudget
      ? STREAM_THINKING_IDLE_TIMEOUT_MS // 5min before first visible token
      : STREAM_FIRST_EVENT_TIMEOUT_MS; // 45s
  const baseHardTimeoutMs =
    localBackend || usesSilentReasoningBudget
      ? STREAM_THINKING_HARD_TIMEOUT_MS // 30min absolute cap before output
      : STREAM_HARD_TIMEOUT_MS; // 90s
  // Providers can stream one token per event. The character cap bounds all nonempty deltas.
  const MAX_TOOLCALL_DELTA_CHARS = 1_000_000;
  const MAX_EMPTY_TOOLCALL_DELTAS = 20_000;
  let logicalTurnStartedAt = 0;
  let firstProviderEventAt: number | undefined;
  let providerDurationMs = 0;

  try {
    while (turn < effectiveMaxTurns) {
      options.signal?.throwIfAborted();
      turn++;
      if (logicalTurnStartedAt === 0) logicalTurnStartedAt = Date.now();
      toolMap = new Map((options.tools ?? []).map((t) => [t.name, t]));

      // Estimate message payload size for diagnostics AND for scaling the
      // first-event watchdog with prompt size. The char-counting loop is O(n)
      // over the full message history and runs every turn — cheap (a
      // sub-millisecond scan of a few hundred KB) even uncondensed.
      const msgChars = countMessageChars(messages);
      // Scale the first-event watchdog on the plain remote path: prefill time
      // grows linearly with prompt tokens (~3-5K tok/s observed), so a large
      // prompt legitimately needs longer than 45s to reach its first event.
      let firstEventTimeoutMs: number;
      let initialHardTimeoutMs: number;
      if (baseFirstEventTimeoutMs === STREAM_FIRST_EVENT_TIMEOUT_MS) {
        const promptTokens = Math.ceil(msgChars / 3); // conservative: ~3 chars/token
        const scaled = scaledFirstEventTimeoutMs(promptTokens);
        firstEventTimeoutMs = scaled ?? baseFirstEventTimeoutMs;
        // The hard cap must never fire before the first-event budget or it
        // becomes the abort path instead of the safety net.
        initialHardTimeoutMs = Math.max(baseHardTimeoutMs, firstEventTimeoutMs + 30_000);
      } else {
        firstEventTimeoutMs = baseFirstEventTimeoutMs;
        initialHardTimeoutMs = baseHardTimeoutMs;
      }
      if (_diagFn) {
        diag("turn_start", {
          turn,
          messages: messages.length,
          chars: msgChars,
          provider: options.provider,
          model: options.model,
          thinking: options.thinking ?? "off",
          firstEventTimeoutMs,
          initialHardTimeoutMs,
          localBackend,
        });
      }

      // ── Initial steering poll: catch messages queued before the first LLM call ──
      if (firstTurn && options.getSteeringMessages) {
        const steering = await options.getSteeringMessages();
        if (steering && steering.length > 0) {
          for (const msg of steering) {
            yield { type: "steering_message" as const, content: msg.content };
            messages.push(msg);
          }
        }
      }
      firstTurn = false;

      // ── Mid-loop context transform (compaction / truncation) ──
      if (options.transformContext) {
        diag("transform_start");
        const pendingMessages =
          usageAnchorIndex === undefined ? [] : messages.slice(usageAnchorIndex + 1);
        const transformed = await options.transformContext(messages, {
          usage: latestProviderUsage,
          pendingMessages,
        });
        if (transformed !== messages) {
          diag("transform_compacted", {
            before: messages.length,
            after: transformed.length,
          });
          messages.length = 0;
          messages.push(...transformed);
          latestProviderUsage = undefined;
          usageAnchorIndex = undefined;
        }
        diag("transform_end");
      }

      // ── Repair tool pairing: ensure every tool_use has an adjacent tool_result ──
      repairToolPairingAdjacent(messages);

      // ── Call LLM with overflow recovery ──
      let response;
      let liveAccountId = options.accountId;
      // Per-attempt abort controller: allows idle timeout to abort the stream
      // without affecting the caller's signal. The caller's abort is forwarded.
      const streamController = new AbortController();
      let idleTimer: ReturnType<typeof setTimeout> | null = null;
      let hardTimer: ReturnType<typeof setTimeout> | null = null;
      let idleTimedOut = false;
      let providerAttemptStartedAt: number | undefined;

      // Stream event counters — declared here so timeout callbacks can access them
      let streamEventCount = 0;
      let receivedBytes = false;
      const previousFailures = connectionFailures;
      connectionFailures = 0;
      let lastEventTime = Date.now();
      let streamCallStart = Date.now();
      // Track event types for diagnostics — shows what arrived before a stall
      const eventTypeCounts: Record<string, number> = {};
      let lastEventType = "";
      let toolcallDeltaChars = 0;
      let emptyToolcallDeltas = 0;
      let runawayDetected: { kind: "chars" | "empty"; chars: number; events: number } | null = null;
      // Text streamed this attempt — preserved across transport-failure retries
      // instead of being discarded and re-billed (see the retry branch below).
      let attemptText = "";
      // Stream-rule hit for this attempt (set right before aborting the stream)
      // plus thinking volume, which only feeds the aborted attempt's usage estimate.
      let streamRuleHit: StreamRuleMatch | null = null;
      let attemptThinkingChars = 0;
      streamRuleMonitor?.beginAttempt();
      // Track consumer processing time — helps distinguish "API stopped sending"
      // from "our consumer was slow to pull the next event"
      let lastYieldEndTime = Date.now();
      let maxConsumerLagMs = 0;

      // Forward caller abort to the per-attempt controller
      const forwardAbort = () => streamController.abort();
      options.signal?.addEventListener("abort", forwardAbort, { once: true });

      // Three-phase idle timeout:
      //  - Before first event: STREAM_FIRST_EVENT_TIMEOUT_MS (45s) -- Opus can
      //    take 30s+ to start on large contexts, that's not a stall.
      //  - After output event (text_delta, server_toolcall): STREAM_IDLE_TIMEOUT_MS
      //    (90s) -- once output is streaming, sustained silence is a stall.
      //    Inside an open tool call the budget is STREAM_TOOL_INPUT_IDLE_TIMEOUT_MS
      //    (5min), since buffered tool input legitimately arrives in bursts.
      //  - After thinking events only: STREAM_THINKING_IDLE_TIMEOUT_MS (10min) --
      //    thinking can be silent on the wire for minutes before output.
      //
      // In non-streaming fallback mode the entire response arrives in a single
      // HTTP round-trip, so the idle timer is disabled -- only the hard timeout
      // applies. Synthesized events all arrive at once when the response returns.
      let hasReceivedEvent = false;
      let hasReceivedThinking = false;
      let toolInputOpen = false;
      const resetIdleTimer = () => {
        if (useNonStreamingFallback) return; // no inter-event idle in non-streaming mode
        if (idleTimer) clearTimeout(idleTimer);
        const timeoutMs = hasReceivedEvent
          ? toolInputOpen
            ? STREAM_TOOL_INPUT_IDLE_TIMEOUT_MS
            : STREAM_IDLE_TIMEOUT_MS
          : hasReceivedThinking
            ? STREAM_THINKING_IDLE_TIMEOUT_MS
            : firstEventTimeoutMs;
        // An infinite budget means "no watchdog" — never arm a timer for it.
        if (!Number.isFinite(timeoutMs)) return;
        idleTimer = setTimeout(() => {
          diag("idle_timeout_fired", {
            events: streamEventCount,
            sinceLastEventMs: Date.now() - lastEventTime,
            lastEventType,
            maxConsumerLagMs,
            phase: hasReceivedEvent
              ? toolInputOpen
                ? "mid_tool_input"
                : "mid_stream"
              : hasReceivedThinking
                ? "post_thinking"
                : "first_event",
            eventTypes: eventTypeCounts,
          });
          idleTimedOut = true;
          streamController.abort();
        }, timeoutMs);
      };

      // Hard timeout: absolute cap per LLM call. Safety net for streams that
      // keep sending sparse events (e.g. keep-alive pings) but never complete.
      // Extended dynamically when thinking events arrive (see thinking_delta handler).
      // Non-streaming fallback uses a single larger cap since there's no stream
      // to observe -- just wait for the full response up to the cap.
      let hardTimeoutMs = useNonStreamingFallback
        ? nonStreamingHardTimeoutMs
        : initialHardTimeoutMs;
      hardTimer = setTimeout(() => {
        diag("hard_timeout_fired", {
          events: typeof streamEventCount !== "undefined" ? streamEventCount : 0,
          nonStreaming: useNonStreamingFallback,
        });
        idleTimedOut = true;
        streamController.abort();
      }, hardTimeoutMs);

      try {
        diag("stream_call", { nonStreaming: useNonStreamingFallback });
        providerCalls++;
        if (useNonStreamingFallback) nonStreamingCalls++;
        // The fallback is silent by design, so a session can keep dropping into
        // it without anyone noticing. Each entry costs two stalled attempts
        // first (STALL_RETRIES_BEFORE_NON_STREAMING), and a non-streamed turn
        // that fails late is replayed in full instead of resuming from partial
        // output — those tokens get paid for twice, and nothing renders until
        // the whole reply lands. Three entries is no longer bad luck.
        //
        // Counts entries, not share: the flag is cleared after every actionable
        // response (see below), so a healthy majority of calls is streaming
        // even in a session that is falling back constantly.
        if (!warnedNonStreaming && nonStreamingCalls >= 3) {
          warnedNonStreaming = true;
          diag("non_streaming_session", {
            nonStreamingCalls,
            providerCalls,
            provider: options.provider,
            model: options.model,
            impact:
              "streaming is disabled for this session after repeated stalls: failed turns are " +
              "re-billed in full instead of resuming from partial output, and replies appear only " +
              "when complete",
          });
        }
        streamCallStart = Date.now();
        providerAttemptStartedAt = streamCallStart;
        // Re-resolve auth per turn. A refresh performed by any process sharing
        // auth.json invalidates the access token captured when this run began,
        // so a pinned key silently dies partway through a long run. A resolver
        // failure is not fatal here: fall back to the captured credential and
        // let the provider report the real auth error.
        let liveApiKey = options.apiKey;
        if (options.resolveCredentials) {
          try {
            const fresh = await options.resolveCredentials();
            liveApiKey = fresh.apiKey;
            // The account belongs to the credential: a ChatGPT plan that fell
            // back to an OpenAI API key must drop it, or the key rides the plan route.
            liveAccountId = fresh.accountId;
          } catch (credErr) {
            diag("credential_refresh_failed", {
              error: (credErr instanceof Error ? credErr.message : String(credErr)).slice(0, 200),
            });
          }
        }
        // Hedge a late first event with one duplicate request — only on the
        // plain remote streaming path (local/silent-reasoning budgets are long
        // by design; non-streaming has no first event) and only when the
        // previous response proves the prompt prefix is warm in cache.
        const hedgeAfterMs =
          baseFirstEventTimeoutMs === STREAM_FIRST_EVENT_TIMEOUT_MS && !useNonStreamingFallback
            ? firstEventHedgeDelayMs({
                priorUsage: latestProviderUsage,
                msSincePriorResponse: Date.now() - latestProviderUsageAt,
                newPromptTokens: Math.ceil(
                  countMessageChars(
                    usageAnchorIndex === undefined
                      ? messages
                      : messages.slice(usageAnchorIndex + 1),
                  ) / 3,
                ),
                firstEventTimeoutMs,
                prefillMsPer1kTokens: PREFILL_TIMEOUT_MS_PER_1K_TOKENS,
              })
            : null;
        const hedgeStartedAt = Date.now();
        // The hedge must send the identical request; snapshot the history.
        const requestMessages = hedgeAfterMs === null ? messages : messages.slice();
        const result = hedgedStream({
          signal: streamController.signal,
          hedgeAfterMs,
          onHedgeStarted: () => {
            diag("hedge_started", {
              afterMs: Date.now() - hedgeStartedAt,
              provider: options.provider,
              model: options.model,
            });
          },
          onSettled: (winner, hedged) => {
            if (hedged) {
              diag("hedge_settled", {
                winner,
                ttfMs: Date.now() - hedgeStartedAt,
                provider: options.provider,
                model: options.model,
              });
            }
          },
          start: (signal, arm) =>
            stream({
              provider: options.provider,
              model: options.model,
              messages: requestMessages,
              tools: options.tools,
              deferredTools: options.deferredTools,
              serverTools: options.serverTools,
              toolChoice: options.toolChoice,
              webSearch:
                typeof options.webSearch === "function" ? options.webSearch() : options.webSearch,
              // Clamped to whatever ceiling this route has already rejected us for
              // (identity when nothing has been learned).
              maxTokens: clampOutputTokens(ceilingKey, options.maxTokens),
              temperature: options.temperature,
              // Local servers all accept "low"; elsewhere a changed effort drops the cache.
              thinking:
                reasoningHitLimit && options.provider === "local" && options.thinking
                  ? "low"
                  : options.thinking,
              thinkingLevels: options.thinkingLevels,
              apiKey: liveApiKey,
              baseUrl: options.baseUrl,
              signal,
              accountId: liveAccountId,
              transportSessionId: options.transportSessionId,
              cacheRetention: options.cacheRetention,
              // A hedge duplicates an already-observed request; observe it once.
              onContextPrepared: arm === "primary" ? options.onContextPrepared : undefined,
              promptCacheKey: options.promptCacheKey,
              serviceTier: options.serviceTier,
              strictTools: options.strictTools,
              supportsImages: options.supportsImages,
              supportsVideo: options.supportsVideo,
              compaction: options.compaction,
              clearToolUses: options.clearToolUses,
              defaultHeaders: options.defaultHeaders,
              providerOptions: options.providerOptions,
              fetch: options.fetch ?? connection.fetch,
              // Raw bytes (incl. SSE pings) prove the connection is alive during
              // silent thinking; only re-arm an armed timer, never mid-yield.
              onTransportActivity: () => {
                receivedBytes = true;
                if (idleTimer && !streamController.signal.aborted) resetIdleTimer();
              },
              // Flip to non-streaming fallback after repeated stream stalls.
              ...(useNonStreamingFallback ? { streaming: false } : {}),
            }),
        });
        diag("stream_created", { setupMs: Date.now() - streamCallStart });

        // Suppress unhandled rejection if the iterator path throws first
        result.response.catch(() => {});

        // Forward streaming deltas — reset idle timer on each event
        streamEventCount = 0;
        hasReceivedEvent = false;
        lastEventTime = Date.now();
        streamCallStart = Date.now();
        // Reset to streamCallStart so the first event's consumerLag reflects
        // network/provider latency, not the time spent before stream() returned.
        lastYieldEndTime = Date.now();
        resetIdleTimer();
        for await (const event of result) {
          // Measure consumer lag: time between finishing previous yield and
          // receiving this event. For event #1 this still includes network/
          // provider latency; for subsequent events it isolates how long
          // React/UI rendering held up the next pull.
          const pullTime = Date.now();
          const consumerLag = pullTime - lastYieldEndTime;
          // Only track mid-stream lag — first event lag is dominated by
          // server-side TTFB and would mask real UI starvation issues.
          if (streamEventCount > 0 && consumerLag > maxConsumerLagMs) {
            maxConsumerLagMs = consumerLag;
          }

          streamEventCount++;
          if (firstProviderEventAt === undefined) firstProviderEventAt = pullTime;
          eventTypeCounts[event.type] = (eventTypeCounts[event.type] ?? 0) + 1;
          lastEventType = event.type;
          if (event.type === "toolcall_delta") toolInputOpen = true;
          else if (event.type === "toolcall_done") toolInputOpen = false;

          // Flip to mid-stream timeout on confirmed output events — text
          // deltas, completed tool calls, and tool call deltas (large file
          // writes can stream toolcall_delta for minutes without any text_delta).
          // Reasoning models (MiMo) are handled separately below — they can
          // stream hundreds of thinking events then pause minutes before output.
          if (
            (event.type === "text_delta" ||
              event.type === "server_toolcall" ||
              event.type === "toolcall_delta") &&
            !hasReceivedEvent
          ) {
            hasReceivedEvent = true;
            // Extend hard timeout now that output is actively streaming.
            // Long responses (plan mode, detailed code) can exceed 90s while
            // events flow continuously — the idle timeout (10s) catches real stalls.
            if (hardTimer && hardTimeoutMs < STREAM_OUTPUT_HARD_TIMEOUT_MS) {
              clearTimeout(hardTimer);
              hardTimeoutMs = STREAM_OUTPUT_HARD_TIMEOUT_MS;
              hardTimer = setTimeout(() => {
                diag("hard_timeout_fired", { events: streamEventCount });
                idleTimedOut = true;
                streamController.abort();
              }, hardTimeoutMs);
            }
          }
          // Track thinking events — extends idle timeout and hard timeout
          // so reasoning models aren't killed during thinking→output transition.
          // Hidden reasoning (thinking display off on a model that always
          // reasons) arrives as a flagged keepalive; it needs the same budget.
          if (
            (event.type === "thinking_delta" ||
              (event.type === "keepalive" && event.reasoning === true)) &&
            !hasReceivedThinking
          ) {
            hasReceivedThinking = true;
            // Extend the hard timeout now that we know the model is reasoning
            if (hardTimer) clearTimeout(hardTimer);
            hardTimeoutMs = STREAM_THINKING_HARD_TIMEOUT_MS;
            hardTimer = setTimeout(() => {
              diag("hard_timeout_fired", { events: streamEventCount });
              idleTimedOut = true;
              streamController.abort();
            }, hardTimeoutMs);
          }

          const now = Date.now();
          const gap = now - lastEventTime;
          // Log first event and any suspiciously long gaps
          if (streamEventCount === 1) {
            diag("first_event", { type: event.type, ttfMs: now - streamCallStart });
          } else if (gap > 3000) {
            diag("slow_gap", {
              type: event.type,
              gapMs: gap,
              eventNum: streamEventCount,
              sinceStartMs: now - streamCallStart,
            });
          }
          lastEventTime = now;
          // The event is in hand -- the API has proven liveness, so stop the idle
          // timer for the duration of downstream processing. We re-arm it after
          // the yield completes (see below) so the idle window measures only API
          // silence, never the time our consumer/UI spent rendering this event.
          if (idleTimer) {
            clearTimeout(idleTimer);
            idleTimer = null;
          }
          if (event.type === "text_delta") {
            attemptText += event.text;
            // A matching delta is never yielded: abort through the per-attempt
            // controller (not the caller's signal) and retry below.
            streamRuleHit = streamRuleMonitor?.checkText(event.text) ?? null;
            if (streamRuleHit) {
              streamController.abort();
              break;
            }
            yield { type: "text_delta" as const, text: event.text };
          } else if (event.type === "thinking_delta") {
            attemptThinkingChars += event.text.length;
            yield { type: "thinking_delta" as const, text: event.text };
          } else if (event.type === "server_toolcall") {
            yield {
              type: "server_tool_call" as const,
              id: event.id,
              name: event.name,
              input: event.input,
            };
          } else if (event.type === "server_toolresult") {
            yield {
              type: "server_tool_result" as const,
              toolUseId: event.toolUseId,
              resultType: event.resultType,
              data: event.data,
            };
          } else if (event.type === "toolcall_delta") {
            const chunkChars = event.argsJson?.length ?? 0;
            toolcallDeltaChars += chunkChars;
            if (chunkChars === 0) emptyToolcallDeltas++;
            // The tool call is still partial here — it only reaches the
            // assistant message (and execution) via result.response, which a
            // rule hit never awaits.
            streamRuleHit =
              streamRuleMonitor?.checkToolArgs(event.id, event.name, event.argsJson ?? "") ?? null;
            if (streamRuleHit) {
              streamController.abort();
              break;
            }
            if (
              toolcallDeltaChars > MAX_TOOLCALL_DELTA_CHARS ||
              emptyToolcallDeltas > MAX_EMPTY_TOOLCALL_DELTAS
            ) {
              runawayDetected = {
                kind: toolcallDeltaChars > MAX_TOOLCALL_DELTA_CHARS ? "chars" : "empty",
                chars: toolcallDeltaChars,
                events: eventTypeCounts.toolcall_delta,
              };
              diag("runaway_toolcall_detected", {
                ...runawayDetected,
                provider: options.provider,
                model: options.model,
              });
              streamController.abort();
              // A buffered response can still resolve after abort; never execute it.
              throw streamController.signal.reason;
            }
            yield {
              type: "toolcall_delta" as const,
              chars: chunkChars,
              toolCallId: event.id,
              name: event.name,
              argsDelta: event.argsJson ?? "",
            };
          }
          lastYieldEndTime = Date.now();
          // Re-arm the idle timer only now that we're done yielding -- the
          // countdown to the next event excludes the render time above.
          resetIdleTimer();
        }

        if (streamRuleHit && streamRuleMonitor) {
          const attempt = streamRuleMonitor.recordTrigger(streamRuleHit.rules);
          const ruleNames = streamRuleHit.rules.map((rule) => rule.name);
          // Providers report no usage for an aborted stream, but the prompt and
          // the streamed output were billed. The previous request's reported
          // prompt (system + tools + history, as the provider counted it) was
          // re-sent as a cached prefix; only messages added since are new.
          // Without a prior request, fall back to ~4 chars/token of history.
          const priorPrompt = latestProviderUsage
            ? latestProviderUsage.inputTokens +
              (latestProviderUsage.cacheRead ?? 0) +
              (latestProviderUsage.cacheWrite ?? 0)
            : 0;
          const newChars =
            priorPrompt > 0 && usageAnchorIndex !== undefined
              ? countMessageChars(messages.slice(usageAnchorIndex + 1))
              : msgChars;
          const abortedUsage: Usage = {
            inputTokens: Math.ceil(newChars / 4),
            outputTokens: Math.ceil(
              (attemptText.length + attemptThinkingChars + toolcallDeltaChars) / 4,
            ),
            ...(priorPrompt > 0 ? { cacheRead: priorPrompt } : {}),
          };
          totalUsage.inputTokens += abortedUsage.inputTokens;
          totalUsage.outputTokens += abortedUsage.outputTokens;
          if (abortedUsage.cacheRead) {
            totalUsage.cacheRead = (totalUsage.cacheRead ?? 0) + abortedUsage.cacheRead;
          }
          diag("stream_rule_triggered", {
            rules: ruleNames.join(","),
            source: streamRuleHit.source,
            toolName: streamRuleHit.toolName,
            attempt,
            maxAttempts: streamRuleMonitor.maxRetries,
            discardedChars: attemptText.length + toolcallDeltaChars,
            provider: options.provider,
            model: options.model,
          });
          // The partial assistant message is discarded: nothing was pushed to
          // `messages`, so only the reminder lands before the replay.
          messages.push(buildStreamRuleReminder(streamRuleHit.rules));
          yield {
            type: "stream_rule_triggered" as const,
            rules: ruleNames,
            source: streamRuleHit.source,
            ...(streamRuleHit.toolName !== undefined ? { toolName: streamRuleHit.toolName } : {}),
            attempt,
            maxAttempts: streamRuleMonitor.maxRetries,
            usage: abortedUsage,
          };
          // Silent retry: hosts roll back the streamed partial exactly as for
          // any other replayed attempt.
          yield {
            type: "retry" as const,
            reason: "stream_rule" as const,
            attempt,
            maxAttempts: streamRuleMonitor.maxRetries,
            delayMs: 0,
            silent: true,
          };
          turn--; // The discarded attempt does not consume a turn.
          continue;
        }

        diag("stream_done", {
          events: streamEventCount,
          totalMs: Date.now() - streamCallStart,
          maxConsumerLagMs,
          eventTypes: eventTypeCounts,
        });
        response = await result.response;
        if (firstProviderEventAt === undefined) firstProviderEventAt = Date.now();
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        const networkCode = networkErrorCode(err);
        diag("stream_error", {
          ...(networkCode ? { networkCode } : {}),
          receivedBytes,
          error: errMsg.slice(0, 200),
          events: streamEventCount,
          totalMs: Date.now() - streamCallStart,
          idleTimedOut,
          aborted: !!options.signal?.aborted,
          eventTypes: eventTypeCounts,
          provider: options.provider,
          model: options.model,
        });
        // Subscription/plan usage-window exhaustion (e.g. Anthropic OAuth plan
        // out of usage). Not a transient throttle — retrying just burns minutes
        // before failing, which looks like a hang. Surface immediately so the
        // host UI shows a clear "usage finished" message. The conversation in
        // `messages` is left intact so the user can resume once it resets.
        if (isUsageLimitError(err)) {
          diag("usage_limit_reached", {
            provider: options.provider,
            model: options.model,
          });
          throw err;
        }
        // The provider named an output-token ceiling. Remember it for this
        // provider+route+model so every later turn is clamped up front, and
        // replay this turn once against the limit it just told us.
        const statedCeiling = parseOutputTokenCeiling(err);
        if (statedCeiling !== null) {
          rememberOutputCeiling(ceilingKey, statedCeiling);
          diag("output_ceiling_learned", {
            ceiling: statedCeiling,
            requested: options.maxTokens,
            provider: options.provider,
            model: options.model,
          });
          if (outputCeilingRetries < MAX_OUTPUT_CEILING_RETRIES) {
            outputCeilingRetries++;
            yield {
              type: "retry" as const,
              reason: "provider_error" as const,
              attempt: outputCeilingRetries,
              maxAttempts: MAX_OUTPUT_CEILING_RETRIES,
              delayMs: 0,
              silent: true,
            };
            turn--; // The rejected request never reached the model.
            continue;
          }
        }

        // Context overflow: try a forced compaction before giving up.
        // The pre-turn transformContext check uses estimated tokens, which can
        // underestimate code-heavy content. When the API confirms overflow we
        // compact unconditionally and retry the turn, capped at
        // MAX_OVERFLOW_COMPACTIONS to avoid loops when compaction can't reduce
        // enough (e.g. single huge user message).
        if (isContextOverflow(err)) {
          const overflowDetails = extractContextOverflowDetails(err);
          diag("context_overflow_detected", {
            ...overflowDetails,
            error: errMsg.slice(0, 500),
            messages: messages.length,
          });

          const overflowToolResultMaxChars = Math.min(
            options.maxToolResultChars ?? 100_000,
            100_000,
          );
          if (!toolResultTruncationAttempted) {
            toolResultTruncationAttempted = true;
            const truncated = truncateOversizedToolResults(messages, overflowToolResultMaxChars);
            diag("overflow_tool_result_truncation", {
              truncated,
              maxChars: overflowToolResultMaxChars,
            });
            if (truncated) {
              yield {
                type: "retry" as const,
                reason: "overflow_compact" as const,
                attempt: overflowCompactionAttempts + 1,
                maxAttempts: MAX_OVERFLOW_COMPACTIONS,
                delayMs: 0,
                ...overflowDetails,
                silent: true,
              };
              turn--;
              continue;
            }
          }

          if (options.transformContext && overflowCompactionAttempts < MAX_OVERFLOW_COMPACTIONS) {
            overflowCompactionAttempts++;
            diag("overflow_compact_start", {
              attempt: overflowCompactionAttempts,
              maxAttempts: MAX_OVERFLOW_COMPACTIONS,
              messages: messages.length,
              ...overflowDetails,
            });
            try {
              const pendingMessages =
                usageAnchorIndex === undefined ? [] : messages.slice(usageAnchorIndex + 1);
              const compacted = await options.transformContext(messages, {
                force: true,
                usage: latestProviderUsage,
                pendingMessages,
              });
              if (compacted !== messages && compacted.length < messages.length) {
                messages.length = 0;
                messages.push(...compacted);
                latestProviderUsage = undefined;
                usageAnchorIndex = undefined;
                diag("overflow_compact_success", {
                  attempt: overflowCompactionAttempts,
                  messages: messages.length,
                  ...overflowDetails,
                });
                yield {
                  type: "retry" as const,
                  reason: "overflow_compact" as const,
                  attempt: overflowCompactionAttempts,
                  maxAttempts: MAX_OVERFLOW_COMPACTIONS,
                  delayMs: 0,
                  ...overflowDetails,
                };
                turn--;
                continue;
              }
              diag("overflow_compact_noop", {
                attempt: overflowCompactionAttempts,
                before: messages.length,
                after: compacted.length,
                ...overflowDetails,
              });
            } catch (compactErr) {
              diag("overflow_compact_failed", {
                error: compactErr instanceof Error ? compactErr.message : String(compactErr),
                ...overflowDetails,
              });
            }
          }
          yield { type: "error" as const, error: err instanceof Error ? err : new Error(errMsg) };
          throw err;
        }
        // Transient provider errors (5xx), overload, and rate-limit: exponential backoff.
        const overloadKind = classifyOverload(err);
        if (overloadRetries < MAX_OVERLOAD_RETRIES && overloadKind) {
          overloadRetries++;
          // Honor a server-stated reset time (e.g. Gemini's RetryInfo.retryDelay)
          // when present, so we wait exactly as long as the provider asked
          // instead of guessing with blind exponential backoff. Fall back to
          // exponential backoff otherwise.
          const serverDelayMs = serverResetDelayMs(err);
          const delayMs =
            serverDelayMs !== undefined
              ? Math.min(serverDelayMs, OVERLOAD_MAX_DELAY_MS)
              : Math.min(
                  OVERLOAD_BASE_DELAY_MS * 2 ** (overloadRetries - 1),
                  OVERLOAD_MAX_DELAY_MS,
                );
          diag("retry", {
            reason: overloadKind,
            attempt: overloadRetries,
            maxAttempts: MAX_OVERLOAD_RETRIES,
            delayMs,
          });
          yield {
            type: "retry" as const,
            reason: overloadKind,
            attempt: overloadRetries,
            maxAttempts: MAX_OVERLOAD_RETRIES,
            delayMs,
          };
          await abortableSleep(delayMs, options.signal);
          turn--; // Don't count the failed turn
          continue;
        }
        if (runawayDetected) {
          diag("runaway_toolcall_aborted", {
            ...runawayDetected,
            provider: options.provider,
            model: options.model,
          });
          if (runawayToolcallRetries < MAX_RUNAWAY_TOOLCALL_RETRIES) {
            runawayToolcallRetries++;
            const delayMs = RUNAWAY_TOOLCALL_RETRY_DELAY_MS * runawayToolcallRetries;
            const splitHint = addSplitToolCallHint();
            diag("retry", {
              splitHint,
              reason: "runaway_toolcall",
              attempt: runawayToolcallRetries,
              maxAttempts: MAX_RUNAWAY_TOOLCALL_RETRIES,
              delayMs,
              ...runawayDetected,
            });
            yield {
              type: "retry" as const,
              reason: "runaway_toolcall" as const,
              attempt: runawayToolcallRetries,
              maxAttempts: MAX_RUNAWAY_TOOLCALL_RETRIES,
              delayMs,
              silent: true,
            };
            await abortableSleep(delayMs, options.signal);
            turn--; // The aborted provider attempt does not consume a turn.
            continue;
          }

          const detail =
            runawayDetected.kind === "chars"
              ? "The tool input was still too large"
              : "The provider kept sending empty tool input";
          yield {
            type: "error" as const,
            error: new Error(
              `${detail} after ${MAX_RUNAWAY_TOOLCALL_RETRIES} automatic retries. ` +
                "Ask for smaller steps or switch models and retry. Your conversation is preserved.",
            ),
          };
          break;
        }
        const responses = usesOpenAIResponses({
          provider: options.provider,
          baseUrl: options.baseUrl,
          accountId: liveAccountId,
        });
        const malformed = isMalformedStream(err);
        const socketDrop = isTransportFailure(err);
        const transportFailure =
          (idleTimedOut || malformed || socketDrop) && !options.signal?.aborted;
        const attemptMs = Date.now() - streamCallStart;
        if (transportFailure && toolInputOpen) stalledInToolCall = true;
        // The provider answered and then went quiet — as opposed to never
        // answering at all. Non-streamed attempts carry no events, so this
        // stays sticky from the streamed attempts that preceded them.
        if (transportFailure && (receivedBytes || streamEventCount > 0))
          stalledAfterConnecting = true;
        // Responses always streams. Discard failed pools even on the last attempt so manual retry is fresh.
        if (!options.fetch && transportFailure) {
          if (
            socketDrop &&
            !malformed &&
            !idleTimedOut &&
            !receivedBytes &&
            streamEventCount === 0
          ) {
            connectionFailures = previousFailures + 1;
          }
          if (responses || (connectionFailures === 2 && stallRetries < MAX_STALL_RETRIES)) {
            connection.renew();
            diag("session_connection_renewed", {
              provider: options.provider,
              model: options.model,
              stallRetries: Math.min(stallRetries + 1, MAX_STALL_RETRIES),
            });
          }
        }
        if (transportFailure && stallRetries < MAX_STALL_RETRIES) {
          stallRetries++;
          const cause = malformed
            ? "malformed_stream"
            : socketDrop
              ? "socket_drop"
              : "stream_stall";
          if (
            !responses &&
            !useNonStreamingFallback &&
            stallRetries >= STALL_RETRIES_BEFORE_NON_STREAMING
          ) {
            useNonStreamingFallback = true;
            diag("non_streaming_fallback_enabled", {
              stallRetries,
              provider: options.provider,
              model: options.model,
              cause,
            });
          }
          const delayMs = Math.min(STALL_DELAY_MS * 2 ** (stallRetries - 1), 8_000);
          // Preserve partial output: everything streamed before the drop is
          // already paid for (output tokens) and already shown to the user.
          // Keep it as a completed assistant message + continuation instruction
          // instead of replaying the whole turn from scratch (a replay re-bills
          // 100% of the pre-drop output). Skipped when a
          // tool call was mid-stream: partial tool-call JSON is unusable, and
          // the model must re-issue the call intact on the replay.
          let preservedChars = 0;
          if (attemptText.length >= MIN_PARTIAL_PRESERVE_CHARS && !eventTypeCounts.toolcall_delta) {
            messages.push({
              role: "assistant" as const,
              content: [{ type: "text" as const, text: attemptText }],
            });
            messages.push({
              role: "user" as const,
              content: PARTIAL_CONTINUATION_PROMPT,
              provenance: {
                source: "runtime" as const,
                kind: "continuation" as const,
                visibility: "hidden" as const,
              },
            });
            preservedText += attemptText;
            preservedChars = attemptText.length;
          }
          const splitHint =
            toolInputOpen && attemptMs >= VISIBLE_STALL_AFTER_MS && addSplitToolCallHint();
          diag("retry", {
            reason: cause,
            attempt: stallRetries,
            maxAttempts: MAX_STALL_RETRIES,
            delayMs,
            events: streamEventCount,
            nonStreaming: useNonStreamingFallback,
            preservedChars,
            splitHint,
          });
          yield {
            type: "retry" as const,
            reason: "stream_stall" as const,
            attempt: stallRetries,
            maxAttempts: MAX_STALL_RETRIES,
            delayMs,
            silent: stallRetries <= 2 && Date.now() - streamCallStart < VISIBLE_STALL_AFTER_MS,
            ...(preservedChars > 0 ? { preservedChars } : {}),
          };
          await abortableSleep(delayMs, options.signal);
          turn--; // Don't count the failed turn
          continue;
        }
        // Stream stall retries exhausted — surface a clear error so the UI
        // can distinguish "gave up after stalls" from "completed normally".
        if (transportFailure) {
          const cause = malformed
            ? "malformed_stream"
            : socketDrop
              ? "socket_drop"
              : "stream_stall";
          diag("stall_exhausted", {
            stallRetries: MAX_STALL_RETRIES,
            provider: options.provider,
            model: options.model,
            cause,
            nonStreaming: useNonStreamingFallback,
            events: streamEventCount,
            eventTypes: eventTypeCounts,
            lastEventType,
            sinceLastEventMs: Date.now() - lastEventTime,
            attemptDurationMs: attemptMs,
            maxConsumerLagMs,
            stalledAfterConnecting,
            stalledInToolCall,
          });
          if (stalledAfterConnecting) {
            yield {
              type: "error" as const,
              error: new ResponseStalledError(
                `The provider stopped sending data before the response finished, ` +
                  `${MAX_STALL_RETRIES} automatic retries in a row. Your conversation is preserved.`,
                {
                  inToolCall: stalledInToolCall,
                  hint: stalledInToolCall
                    ? "The model was writing one very large tool call each time. Ask it to make the change in smaller pieces (shorter files or several edits), then retry."
                    : "Retry once. If it keeps happening, choose another model or lower the thinking level, and disable any VPN or proxy that may buffer streamed responses.",
                  cause: err,
                },
              ),
            };
            break;
          }
          yield {
            type: "error" as const,
            error: new GGAIError(
              `The connection to the API provider stopped responding after ${MAX_STALL_RETRIES} automatic retries. ` +
                `Your conversation is preserved.`,
              {
                source: "network",
                hint: "Retry once. If it keeps happening on this device, disable any VPN or proxy and allow GG Coder through firewall or antivirus web protection.",
                cause: err,
              },
            ),
          };
          break;
        }
        // Tool pairing 400: orphaned tool_result or tool_use in message history.
        // Run repair and retry once — if repair can't fix it, surface the error.
        if (isToolPairingError(err) && !toolPairingRepaired) {
          toolPairingRepaired = true;
          diag("tool_pairing_repair", { error: errMsg.slice(0, 200) });
          repairToolPairingAdjacent(messages);
          turn--;
          continue;
        }
        // Thinking-block integrity 400: a signed thinking block in the latest
        // assistant message couldn't be validated (commonly a partial signature
        // from an interrupted stream). Strip thinking from history — preserving
        // the reasoning as text — and retry once.
        if (isThinkingBlockError(err) && !thinkingBlocksStripped) {
          thinkingBlocksStripped = true;
          diag("thinking_block_repair", { error: errMsg.slice(0, 200) });
          stripThinkingBlocks(messages);
          turn--;
          continue;
        }
        // Abort errors (user cancellation) — exit loop cleanly instead of
        // crashing the process with an unhandled rejection.
        if (isAbortError(err) || options.signal?.aborted) {
          diag("aborted", { turn, provider: options.provider, model: options.model });
          break;
        }
        // Unhandled error — log before throwing so the crash is traceable
        diag("unhandled_error", {
          error: errMsg.slice(0, 500),
          turn,
          provider: options.provider,
          model: options.model,
        });
        throw err;
      } finally {
        if (providerAttemptStartedAt !== undefined) {
          providerDurationMs += Date.now() - providerAttemptStartedAt;
        }
        if (idleTimer) clearTimeout(idleTimer);
        if (hardTimer) clearTimeout(hardTimer);
        options.signal?.removeEventListener("abort", forwardAbort);
      }

      overloadRetries = 0;
      stallRetries = 0;
      stalledInToolCall = false;
      stalledAfterConnecting = false;

      // Detect empty/degenerate responses — the API occasionally returns 0 tokens
      // with no content, or "thinks" without producing actionable output.
      // Reasoning models (MiMo, DeepSeek) may report outputTokens > 0 from
      // thinking alone while producing no text or tool calls — still a dud.
      const contentArr = Array.isArray(response.message.content) ? response.message.content : null;
      const hasActionableContent =
        response.message.content !== "" &&
        contentArr !== null &&
        contentArr.some(
          (p) => p.type === "text" || p.type === "tool_call" || p.type === "server_tool_call",
        );
      // A completed hosted search is billable even when the answer is missing. Don't replay it.
      if (!hasActionableContent && !response.usage.serverToolUse?.webSearchRequests) {
        if (emptyResponseRetries < MAX_EMPTY_RESPONSE_RETRIES) {
          emptyResponseRetries++;
          diag("retry", {
            reason: "empty_response",
            attempt: emptyResponseRetries,
            maxAttempts: MAX_EMPTY_RESPONSE_RETRIES,
            provider: options.provider,
            model: options.model,
            contentTypes: contentArr?.map((p) => p.type).join(",") ?? "empty",
            stopReason: response.stopReason,
          });
          if (response.stopReason === "max_tokens" && !reasoningHitLimit) {
            reasoningHitLimit = true;
            messages.push({
              role: "user" as const,
              content: SHORTER_REASONING_PROMPT,
              provenance: {
                source: "runtime" as const,
                kind: "continuation" as const,
                visibility: "hidden" as const,
              },
            });
          }
          yield {
            type: "retry" as const,
            reason: "empty_response" as const,
            attempt: emptyResponseRetries,
            maxAttempts: MAX_EMPTY_RESPONSE_RETRIES,
            delayMs: 0,
          };
          turn--; // Don't count the failed turn — keep useNonStreamingFallback set
          // so the retry doesn't bounce back into a streaming connection that
          // will stall again with the same upstream problem.
          continue;
        }
        // Exhausted retries — fall through and let the agent finish, but flag
        // it so the terminal branch warns instead of ending silently.
      }
      const replyPrefix = preservedText;
      preservedText = "";
      const emptyExhausted = !hasActionableContent;
      emptyResponseRetries = 0;
      splitToolCallHintAdded = false;
      reasoningHitLimit = false;
      runawayToolcallRetries = 0;

      // Only clear the non-streaming fallback after an actionable response —
      // an empty non-streaming reply means the upstream issue hasn't resolved,
      // so staying in non-streaming mode avoids retrying into another stall.
      useNonStreamingFallback = false;

      // Accumulate usage
      totalUsage.inputTokens += response.usage.inputTokens;
      totalUsage.outputTokens += response.usage.outputTokens;
      if (response.usage.reasoningTokens) {
        totalUsage.reasoningTokens =
          (totalUsage.reasoningTokens ?? 0) + response.usage.reasoningTokens;
      }
      if (response.usage.cacheRead) {
        totalUsage.cacheRead = (totalUsage.cacheRead ?? 0) + response.usage.cacheRead;
      }
      if (response.usage.cacheWrite) {
        totalUsage.cacheWrite = (totalUsage.cacheWrite ?? 0) + response.usage.cacheWrite;
      }

      if (response.usage.serverToolUse) {
        const totals = (totalUsage.serverToolUse ??= {});
        for (const key of ["webSearchRequests", "webFetchRequests"] as const) {
          const count = response.usage.serverToolUse[key];
          if (count !== undefined) totals[key] = (totals[key] ?? 0) + count;
        }
      }

      // Per-turn prompt-cache health. This is the evidence that decides
      // which providers need a latency cap in resolveCompactionPolicy: a
      // large prompt consistently served mostly uncached is the GLM pattern.
      const cacheHealth = assessCacheHealth(response.usage, {
        provider: options.provider,
        baseUrl: options.baseUrl,
        accountId: liveAccountId,
      });
      if (cacheHealth.ratio !== null) {
        diag("cache_health", {
          promptTokens: cacheHealth.promptTokens,
          cacheRead: cacheHealth.cacheRead,
          ratio: Math.round(cacheHealth.ratio * 100) / 100,
          provider: options.provider,
          model: options.model,
        });
        if (cacheHealth.low && !warnedPromptCacheMiss) {
          warnedPromptCacheMiss = true;
          diag("prompt_cache_miss", {
            promptTokens: cacheHealth.promptTokens,
            cacheRead: cacheHealth.cacheRead,
            ratio: Math.round(cacheHealth.ratio * 100) / 100,
            provider: options.provider,
            model: options.model,
            impact:
              "large prompts are consistently served mostly uncached — every turn re-prefills " +
              "the whole context; if this persists, lower the provider's compaction latency cap " +
              "(resolveCompactionPolicy)",
          });
        }
      }

      // Append assistant message and anchor the provider's authoritative usage
      // at that exact history position. Later tool/user messages stay pending
      // until the next provider request observes them.
      // EXCEPTION: an empty message (retries exhausted) is NOT appended — a
      // contentless assistant turn poisons the history and every subsequent
      // request in the session replays it and comes back empty again.
      if (!emptyExhausted) {
        messages.push(response.message);
        latestProviderUsage = response.usage;
        latestProviderUsageAt = Date.now();
        usageAnchorIndex = messages.length - 1;
      }

      const completedAt = Date.now();
      const outputTokensPerSecond =
        providerDurationMs > 0 && response.usage.outputTokens > 0
          ? response.usage.outputTokens / (providerDurationMs / 1_000)
          : undefined;
      const timing = {
        startedAt: logicalTurnStartedAt,
        ...(firstProviderEventAt !== undefined
          ? {
              firstProviderEventAt,
              ttftMs: Math.max(0, firstProviderEventAt - logicalTurnStartedAt),
            }
          : {}),
        completedAt,
        providerDurationMs,
        ...(outputTokensPerSecond !== undefined ? { outputTokensPerSecond } : {}),
      };
      logicalTurnStartedAt = 0;
      firstProviderEventAt = undefined;
      providerDurationMs = 0;

      yield {
        type: "turn_end" as const,
        turn,
        stopReason: response.stopReason,
        usage: response.usage,
        timing,
      };

      // Server-side tool hit iteration limit — re-send to continue.
      // Do NOT add an extra user message; the API detects the trailing
      // server_tool_use block and resumes automatically.
      if (response.stopReason === "pause_turn") {
        consecutivePauses++;
        if (consecutivePauses >= maxContinuations) {
          break; // Safety limit — fall through to agent_done below
        }
        continue;
      }
      consecutivePauses = 0;

      // Extract tool calls — separate client-executed from provider built-in (e.g. Moonshot $web_search)
      const allToolCalls = extractToolCalls(response.message.content);

      // If no tool calls to execute, check for steering messages before stopping.
      // Check content (not just stopReason) because some providers (e.g. GLM)
      // return finish_reason="stop" even when tool calls are present.
      // emptyExhausted is terminal regardless of stopReason: a contentless
      // response has no tool calls to execute, and falling into the tool path
      // would push an unpaired empty tool message into history.
      if (emptyExhausted || (response.stopReason !== "tool_use" && allToolCalls.length === 0)) {
        // Honest terminal states: a max_tokens / refusal / error stop with no
        // tool calls is NOT a clean completion. For max_tokens, auto-continue
        // a bounded number of times; otherwise warn and preserve the
        // conversation (hosts render the incomplete-output warning).
        if (emptyExhausted) {
          // Provider returned no content after all retries — tell the host so
          // the user sees a failure instead of a prompt that silently ends.
          diag("empty_response_exhausted", {
            provider: options.provider,
            model: options.model,
            stopReason: response.stopReason,
          });
          yield {
            type: "truncated" as const,
            reason: "empty_response" as const,
            continued: false,
            ...(response.stopReason === "max_tokens" ? { outputLimit: true } : {}),
          };
        } else if (response.stopReason === "max_tokens") {
          if (maxTokensContinuations < MAX_OUTPUT_CONTINUATIONS) {
            maxTokensContinuations++;
            diag("max_tokens_continuation", {
              attempt: maxTokensContinuations,
              maxAttempts: MAX_OUTPUT_CONTINUATIONS,
              provider: options.provider,
              model: options.model,
            });
            yield { type: "truncated" as const, reason: "max_tokens" as const, continued: true };
            messages.push({
              role: "user" as const,
              content: MAX_TOKENS_CONTINUATION_PROMPT,
              provenance: {
                source: "runtime" as const,
                kind: "continuation" as const,
                visibility: "hidden" as const,
              },
            });
            continue;
          }
          yield { type: "truncated" as const, reason: "max_tokens" as const, continued: false };
        } else if (response.stopReason === "refusal" || response.stopReason === "error") {
          yield {
            type: "truncated" as const,
            reason:
              response.stopReason === "refusal"
                ? ("refusal" as const)
                : ("provider_error" as const),
            continued: false,
          };
        }
        // Check for queued steering messages — if present, inject and continue
        // the loop instead of returning (follow-up pattern).
        if (options.getSteeringMessages) {
          const steering = await options.getSteeringMessages({ atStop: true });
          if (steering && steering.length > 0) {
            for (const msg of steering) {
              yield { type: "steering_message" as const, content: msg.content };
              messages.push(msg);
            }
            continue; // Next iteration will call LLM with injected messages
          }
        }
        // Follow-up: lower priority than steering — only when agent would otherwise stop.
        if (options.getFollowUpMessages) {
          const followUp = await options.getFollowUpMessages();
          if (followUp && followUp.length > 0) {
            for (const msg of followUp) {
              yield { type: "follow_up_message" as const, content: msg.content };
              messages.push(msg);
            }
            continue;
          }
        }
        yield {
          type: "agent_done" as const,
          totalTurns: turn,
          totalUsage: { ...totalUsage },
        };
        return {
          message: resumedReply(response.message, replyPrefix),
          totalTurns: turn,
          totalUsage: { ...totalUsage },
        };
      }
      const toolCalls: ToolCall[] = [];
      const toolResults: ToolResult[] = [];

      for (const tc of allToolCalls) {
        if (tc.name.startsWith("$")) {
          // Provider built-in tool (e.g. Moonshot $web_search) — not locally executed.
          // Still needs a tool_result for the message history round-trip.
          toolResults.push({
            type: "tool_result",
            toolCallId: tc.id,
            content: JSON.stringify(tc.args),
          });
        } else {
          toolCalls.push(tc);
        }
      }

      let fatalToolArgumentError: Error | null = null;
      let fatalToolArgumentRecoverable = false;
      let fatalToolArgumentToolName = "";
      const markFatalToolArgumentError = (
        error: Error,
        recoverable: boolean,
        toolName: string,
      ): void => {
        fatalToolArgumentError = error;
        fatalToolArgumentRecoverable = recoverable;
        fatalToolArgumentToolName = toolName;
      };
      // Instant interrupt: a steering message arriving while this batch runs
      // preempts it. Separate from options.signal (Stop), which ends the run.
      const preempt = new AbortController();
      const unsubscribeSteering = options.onSteeringAvailable?.(() => preempt.abort());
      const executionOptions: ToolBatchExecutionOptions = {
        transportSessionId: options.transportSessionId,
        signal: options.signal,
        preemptSignal: options.onSteeringAvailable ? preempt.signal : undefined,
        maxToolResultChars: options.maxToolResultChars,
        maxTurnToolResultChars: options.maxTurnToolResultChars,
        transformToolResult: options.transformToolResult,
        resolveTool: options.resolveTool,
        toolMap,
        invalidToolArgumentCounts,
        countedInvalidArguments: new Set<string>(),
        markFatalToolArgumentError,
        seenToolCalls: new Set<string>(),
      };
      const hasSequentialToolCall = toolCalls.some(
        (toolCall) => toolMap.get(toolCall.name)?.executionMode === "sequential",
      );
      let executionResult: ToolBatchExecutionResult;
      try {
        executionResult = hasSequentialToolCall
          ? yield* executeToolCallsMixed(toolCalls, toolResults, executionOptions)
          : yield* executeToolCallsParallel(toolCalls, toolResults, executionOptions);
      } finally {
        unsubscribeSteering?.();
      }
      if (executionResult.preempted) {
        diag("steer_preempted_tools", { turn, provider: options.provider, model: options.model });
      }
      messages.push({ role: "tool", content: executionResult.toolResults });
      // The step is complete and durable-able: assistant message + every tool
      // result are in `messages`, and the tools' side effects have already hit
      // the filesystem. Hosts flush here so a crash before the next provider
      // call cannot lose work that already happened.
      yield { type: "checkpoint" as const, turn };
      // A successful handoff (e.g. a submitted plan) is a clean finish, not an
      // abort. Persist paired results first, then leave approval to the host.
      if (executionResult.endRun) break;
      const toolsAborted = executionResult.aborted;
      // Hand plan failures back to session recovery only after every tool call has a result.
      const searchError = executionOptions.searchError;
      if (
        !toolsAborted &&
        !executionResult.preempted &&
        liveAccountId &&
        searchError?.provider === options.provider
      ) {
        throw searchError;
      }

      if (fatalToolArgumentError) {
        if (fatalToolArgumentRecoverable && !toolArgumentAutoContinueUsed) {
          // One-shot auto-continue: clear this tool's strike count so the
          // model gets a fresh 3-attempt budget, tell the caller (UI) what
          // happened, and fall through to the next turn instead of stopping --
          // exactly what manually sending another message already does.
          toolArgumentAutoContinueUsed = true;
          for (const key of invalidToolArgumentCounts.keys()) {
            if (key.startsWith(`${fatalToolArgumentToolName}:`))
              invalidToolArgumentCounts.delete(key);
          }
          yield {
            type: "retry" as const,
            reason: "tool_argument_glitch" as const,
            attempt: 1,
            maxAttempts: 1,
            delayMs: 0,
            silent: false,
          };
        } else {
          yield { type: "error" as const, error: fatalToolArgumentError };
          break;
        }
      }

      // Exit loop after cleaning up aborted tools
      if (toolsAborted) break;

      // ── Steering messages: inject user messages queued during tool execution ──
      // Polled after tools complete so the next LLM call sees them in context.
      if (options.getSteeringMessages) {
        const steering = await options.getSteeringMessages();
        if (steering && steering.length > 0) {
          for (const msg of steering) {
            yield { type: "steering_message" as const, content: msg.content };
            messages.push(msg);
          }
        }
      }

      // This turn ran tools and wants to continue, but the budget is spent —
      // the while-condition will now end the loop mid-task. Offer the host a
      // bounded extension first (same shape as the max_tokens continuation
      // above); only flag the hard cut-off if it declines or the cap is spent.
      if (turn >= effectiveMaxTurns) {
        let extended = false;
        if (options.onTurnBudgetExhausted && turnExtensions < maxTurnExtensions) {
          const extension = turnExtensions + 1;
          let granted = false;
          try {
            granted = await options.onTurnBudgetExhausted({
              turn,
              maxTurns: effectiveMaxTurns,
              extension,
            });
          } catch {
            granted = false;
          }
          if (granted) {
            turnExtensions = extension;
            effectiveMaxTurns += maxTurns;
            extended = true;
            diag("turn_budget_extended", {
              turn,
              grantedTurns: effectiveMaxTurns,
              extension,
              provider: options.provider,
              model: options.model,
            });
            yield {
              type: "turn_budget_extended" as const,
              turn,
              grantedTurns: effectiveMaxTurns,
              extension,
            };
            messages.push({
              role: "user" as const,
              content: turnBudgetContinuationPrompt(),
              provenance: {
                source: "runtime" as const,
                kind: "continuation" as const,
                visibility: "hidden" as const,
              },
            });
          }
        }
        if (!extended) {
          hitMaxTurns = true;
        }
      }
    }
  } finally {
    if (!options.providerConnection) connection.dispose();
    // Sanitize orphaned server_tool_use blocks on abort.
    // When a stream is aborted mid-server-tool (e.g. web_search), the
    // assistant message containing the server_tool_use may already be in
    // the messages array, but the corresponding web_search_tool_result
    // never arrived.  The API rejects the next request with a 400 if it
    // finds an unmatched server_tool_use, so we strip it here.
    sanitizeOrphanedServerTools(messages);
  }

  // Exceeded max turns — return last assistant message
  let lastAssistant: AssistantMessage | undefined;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]!.role === "assistant") {
      lastAssistant = messages[i] as AssistantMessage;
      break;
    }
  }

  // Hard turn-budget cut-off — surface a terminal signal BEFORE agent_done so
  // the caller knows the run stopped mid-task and the output may be incomplete.
  if (hitMaxTurns) {
    diag("max_turns_reached", {
      turn,
      maxTurns: effectiveMaxTurns,
      extensions: turnExtensions,
      provider: options.provider,
      model: options.model,
    });
    yield {
      type: "max_turns" as const,
      totalTurns: turn,
      maxTurns: effectiveMaxTurns,
    };
  }

  yield {
    type: "agent_done" as const,
    totalTurns: turn,
    totalUsage: { ...totalUsage },
  };

  return {
    message: lastAssistant ?? { role: "assistant" as const, content: [] },
    totalTurns: turn,
    totalUsage: { ...totalUsage },
  };
}

function canonicalToolArgs(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalToolArgs);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [k, canonicalToolArgs(v)]),
    );
  }
  return value;
}

export interface ToolExecutionRecord {
  toolCallId: string;
  content: ToolResultContent;
  isError: boolean;
  endRun?: boolean;
  loadedTools?: string[];
}

interface ToolBatchExecutionOptions {
  searchError?: ProviderError;
  transportSessionId?: string;
  signal?: AbortSignal;
  /** Fires when a steering message preempts this batch (not the Stop button). */
  preemptSignal?: AbortSignal;
  seenToolCalls: Set<string>;
  maxToolResultChars?: number;
  maxTurnToolResultChars?: number;
  transformToolResult?: AgentOptions["transformToolResult"];
  resolveTool?: AgentOptions["resolveTool"];
  toolMap: Map<string, AgentTool>;
  invalidToolArgumentCounts: Map<string, number>;
  /**
   * Invalid-argument failures already counted in this batch. One assistant
   * response is one attempt: parallel calls failing the same way (Haiku 5.5
   * once sent 10 broken `edit` calls at once) add a single strike, so the
   * model always sees the error before the 3-attempt limit can end the run.
   */
  countedInvalidArguments: Set<string>;
  /**
   * `recoverable` flags the case where the failing call's raw args were a
   * completely empty object -- the signature of a provider stream that cut
   * off before emitting any `input_json_delta` for the tool call, rather
   * than the model genuinely misunderstanding the schema. The agent loop
   * gives recoverable failures one bounded auto-continue (exactly what
   * manually sending another message already does) before treating them
   * as fatal.
   */
  markFatalToolArgumentError: (error: Error, recoverable: boolean, toolName: string) => void;
}

interface ToolBatchExecutionResult {
  toolResults: ToolResult[];
  aborted: boolean;
  /** A steering message cut the batch short; the turn continues. */
  preempted: boolean;
  /** A successful tool handed control back to the host. */
  endRun: boolean;
}

interface ToolEventState {
  finalized: boolean;
}

function pushToolEvent(
  eventStream: EventStream<AgentEvent>,
  state: ToolEventState,
  event: AgentEvent,
): void {
  if (!state.finalized) eventStream.push(event);
}

async function executeSingleToolCall(
  toolCall: ToolCall,
  options: ToolBatchExecutionOptions,
  pushEvent: (event: AgentEvent) => void,
): Promise<ToolExecutionRecord> {
  const startTime = Date.now();

  pushEvent({
    type: "tool_call_start" as const,
    toolCallId: toolCall.id,
    name: toolCall.name,
    args: toolCall.args,
  });

  let resultContent: ToolResultContent;
  let details: unknown;
  let isError = false;
  let endRun = false;
  let invalidArgAttempt: number | undefined;
  const loadedTools = new Set<string>();

  let tool = options.toolMap.get(toolCall.name);
  if (!tool && options.resolveTool) {
    tool = options.resolveTool(toolCall.name);
    if (tool) {
      options.toolMap.set(tool.name, tool);
      // Called by name before any load: this result is where it loads.
      loadedTools.add(tool.name);
    }
  }
  if (tool) {
    // Only deduplicate within this assistant response. Sort object keys so
    // semantically identical provider JSON cannot run a side effect twice.
    const signature = JSON.stringify([toolCall.name, canonicalToolArgs(toolCall.args)]);
    if (options.seenToolCalls.has(signature)) {
      const content =
        "Tool call cancelled: an identical call already appeared in this response; this call was not executed.";
      pushEvent({
        type: "tool_call_end" as const,
        toolCallId: toolCall.id,
        result: content,
        isError: true,
        durationMs: Date.now() - startTime,
      });
      return { toolCallId: toolCall.id, content, isError: true };
    }
    options.seenToolCalls.add(signature);
  }
  if (!tool) {
    resultContent = unknownToolMessage(toolCall.name, [...options.toolMap.keys()]);
    isError = true;
  } else {
    try {
      // Strict ("structured outputs") schemas list every property as required
      // with nullable optionals, so providers emit explicit `null` for fields
      // the model meant to omit — Zod's `.optional()` accepts an absent key but
      // rejects `null`. Parse verbatim first so legitimate nulls survive
      // (`.nullable()` fields, MCP rawInputSchema passthrough); only when that
      // fails, retry once with nulls stripped, keeping the original error if
      // both attempts fail.
      let parsed: unknown;
      try {
        parsed = tool.parameters.parse(toolCall.args);
      } catch (originalError) {
        if (tool.rawInputSchema) throw originalError;
        try {
          parsed = tool.parameters.parse(stripNullArguments(toolCall.args));
        } catch {
          throw originalError;
        }
      }
      // Per-tool timeout: combine the caller's signal with a 5-minute default
      // so no single tool can block the agent loop indefinitely.
      // When the caller has no signal, AbortSignal.timeout is used alone.
      // AbortSignal.any() merges them — either firing aborts the tool.
      // A tool with a longer internal budget declares `timeoutMs`; without
      // that, this default preempts the tool's own timeout and replaces its
      // specific error with a generic cancellation.
      const callerSignal = options.signal;
      const toolTimeout = AbortSignal.timeout(toolTimeoutMs(tool, parsed));
      // Instant interrupt: a steering message aborts interruptible tools too.
      const preemptSignal = isInterruptibleTool(tool, toolCall.name)
        ? options.preemptSignal
        : undefined;
      const toolSignals = [callerSignal, toolTimeout, preemptSignal].filter(
        (s): s is AbortSignal => s !== undefined,
      );
      const ctx: ToolContext = {
        transportSessionId: options.transportSessionId,
        signal: toolSignals.length === 1 ? toolTimeout : AbortSignal.any(toolSignals),
        runSignal: callerSignal ?? AbortSignal.any([]),
        toolCallId: toolCall.id,
        onUpdate: (update: unknown) => {
          pushEvent({
            type: "tool_call_update" as const,
            toolCallId: toolCall.id,
            update,
          });
        },
      };
      const raw = await tool.execute(parsed, ctx);
      const normalized = normalizeToolResult(raw);
      endRun = normalized.endRun === true;
      for (const name of normalized.loadedTools ?? []) loadedTools.add(name);
      resultContent = redactValue(normalized.content, toolRedactionOptions());
      details = redactValue(normalized.details, toolRedactionOptions());
      if (options.transformToolResult) {
        try {
          resultContent = options.transformToolResult(
            { name: toolCall.name, args: toolCall.args },
            resultContent,
          );
        } catch {
          // A faulty transform must never fail or alter the tool call.
        }
      }
      for (const key of options.invalidToolArgumentCounts.keys()) {
        if (key.startsWith(`${toolCall.name}:`)) options.invalidToolArgumentCounts.delete(key);
      }
    } catch (err) {
      isError = true;
      if (err instanceof ZodError) {
        // Zod v4's default `.message` is a JSON dump of `.issues`, which
        // the model can't act on. Prettify into "field X: expected Y,
        // received Z" lines so the next call comes back with valid args.
        const prettyError = prettifyError(err);
        const failureKey = `${toolCall.name}:${prettyError}`;
        const alreadyCounted = options.countedInvalidArguments.has(failureKey);
        const failureCount =
          (options.invalidToolArgumentCounts.get(failureKey) ?? 0) + (alreadyCounted ? 0 : 1);
        options.invalidToolArgumentCounts.set(failureKey, failureCount);
        options.countedInvalidArguments.add(failureKey);
        invalidArgAttempt = failureCount;
        const hints = argumentHints(tool, toolCall.args);
        resultContent =
          `Invalid arguments for tool \`${toolCall.name}\`:\n` +
          prettyError +
          (hints ? `\n${hints}` : "") +
          "\nRe-issue the call with each field as the correct type.";
        if (failureCount >= 3) {
          // Empty raw args (no fields at all) is the signature of a provider
          // stream that closed the tool_use block before ever emitting an
          // input_json_delta -- an upstream glitch the model had no way to
          // avoid, not a genuine misunderstanding of the schema. That case is
          // `recoverable`: the agent loop gets one bounded auto-continue
          // before giving up, matching what manually sending another message
          // already fixes in practice.
          const recoverable = Object.keys(toolCall.args ?? {}).length === 0;
          options.markFatalToolArgumentError(
            new GGAIError(
              `The model repeatedly issued invalid arguments for tool \`${toolCall.name}\`. ` +
                `This is usually an upstream model/tool-calling bug` +
                (recoverable ? " (the provider's stream returned empty tool-call arguments)" : "") +
                `. Your conversation is preserved; send another message or switch models to continue.`,
              {
                source: "provider",
                hint:
                  "This is the model/provider's fault, not a ggcoder bug. " +
                  (recoverable
                    ? "ggcoder already retried automatically once; if it recurs, send another message or switch models."
                    : "Send another message or switch models to continue."),
              },
            ),
            recoverable,
            toolCall.name,
          );
        }
      } else if (
        toolCall.name === "web_search" &&
        err instanceof ProviderError &&
        err.provider === "openai"
      ) {
        options.searchError ??= err;
        resultContent =
          "Web search interrupted by a provider error. Retry the search after reconnecting.";
      } else {
        resultContent = redactValue(
          err instanceof Error ? err.message : String(err),
          toolRedactionOptions(),
        );
      }
    }
  }

  // All tool output crosses both an event boundary and the provider-context
  // boundary below. Sanitize every branch, including unknown/validation errors.
  resultContent = redactValue(resultContent, toolRedactionOptions());
  details = redactValue(details, toolRedactionOptions());

  // Instant interrupt: a steering message cut this tool short. Label the result
  // before tool_call_end so the UI shows the same thing the model will read.
  if (
    options.preemptSignal?.aborted &&
    isInterruptibleTool(options.toolMap.get(toolCall.name), toolCall.name)
  ) {
    const marked = markSteerInterrupted({
      toolCallId: toolCall.id,
      content: resultContent,
      isError,
    });
    resultContent = marked.content;
    isError = true;
  }

  const durationMs = Date.now() - startTime;

  pushEvent({
    type: "tool_call_end" as const,
    toolCallId: toolCall.id,
    result: toolResultPreview(resultContent),
    details,
    isError,
    durationMs,
    ...(invalidArgAttempt === undefined ? {} : { invalidArgAttempt }),
  });

  return {
    toolCallId: toolCall.id,
    content: resultContent,
    isError,
    endRun: endRun && !isError,
    ...(loadedTools.size > 0 ? { loadedTools: [...loadedTools].sort() } : {}),
  };
}

/**
 * Runs tool calls for a batch and implements instant interrupt. When the
 * batch's preempt signal fires (a steering message arrived), interruptible
 * tools see their AbortSignal fire; any that finish afterwards are recorded
 * as interrupted (keeping partial output). Ones still running after a short
 * grace are abandoned with an interrupted result. Non-interruptible tools
 * (atomic file writes) are always awaited, so the batch never ends with a
 * half-applied mutation.
 */
function createPreemptTracker(
  options: ToolBatchExecutionOptions,
  eventStream: EventStream<AgentEvent>,
  state: ToolEventState,
  resultsById: Map<string, ToolExecutionRecord>,
  dispatchedIds: Set<string>,
): {
  run: (toolCall: ToolCall) => Promise<void>;
  preempted: () => boolean;
  endRun: () => boolean;
  dispose: () => void;
} {
  const running = new Map<
    string,
    { toolCall: ToolCall; interruptible: boolean; startedAt: number }
  >();
  let graceTimer: ReturnType<typeof setTimeout> | undefined;
  let endRun = false;
  const preemptSignal = options.preemptSignal;
  const abandon = () => {
    graceTimer = undefined;
    for (const [id, entry] of running) {
      if (!entry.interruptible || resultsById.has(id)) continue;
      resultsById.set(id, { toolCallId: id, content: STEER_INTERRUPTED_TEXT, isError: true });
      pushToolEvent(eventStream, state, {
        type: "tool_call_end" as const,
        toolCallId: id,
        result: STEER_INTERRUPTED_TEXT,
        isError: true,
        durationMs: Date.now() - entry.startedAt,
      });
      running.delete(id);
    }
    // Only atomic tools left (or nothing): the stream closes once they settle.
    if (running.size === 0) eventStream.close();
  };
  const onPreempt = () => {
    if (graceTimer === undefined) graceTimer = setTimeout(abandon, PREEMPT_GRACE_MS);
  };
  preemptSignal?.addEventListener("abort", onPreempt, { once: true });
  return {
    async run(toolCall: ToolCall): Promise<void> {
      if (endRun || options.preemptSignal?.aborted) return; // handed off/preempted before dispatch
      dispatchedIds.add(toolCall.id);
      const interruptible = isInterruptibleTool(options.toolMap.get(toolCall.name), toolCall.name);
      running.set(toolCall.id, { toolCall, interruptible, startedAt: Date.now() });
      const record = await executeSingleToolCall(toolCall, options, (event) =>
        pushToolEvent(eventStream, state, event),
      );
      running.delete(toolCall.id);
      if (resultsById.has(toolCall.id)) return; // abandoned after the grace period
      // executeSingleToolCall already labels a call the steer cut short; one
      // that finished just before the steer arrived also counts as interrupted.
      const alreadyMarked =
        typeof record.content === "string"
          ? record.content.startsWith(STEER_INTERRUPTED_TEXT)
          : record.content[0]?.type === "text" &&
            record.content[0].text.startsWith(STEER_INTERRUPTED_TEXT);
      const result =
        interruptible && preemptSignal?.aborted && !alreadyMarked
          ? markSteerInterrupted(record)
          : record;
      resultsById.set(toolCall.id, result);
      if (result.endRun && !result.isError) endRun = true;
      if (preemptSignal?.aborted && graceTimer === undefined && running.size === 0) {
        eventStream.close();
      }
    },
    preempted: () => preemptSignal?.aborted === true,
    endRun: () => endRun,
    dispose: () => {
      if (graceTimer !== undefined) clearTimeout(graceTimer);
      preemptSignal?.removeEventListener("abort", onPreempt);
    },
  };
}

/**
 * Mixed-mode execution: when a batch contains both parallel-safe and
 * sequential tools, group consecutive parallel-safe tools into batches
 * that run concurrently, and execute sequential tools one-at-a-time in
 * their original position. This preserves ordering semantics (a read
 * before a write sees pre-write content) while avoiding the latency
 * penalty of serializing independent read-only tools.
 *
 * Example: [grep, grep, write, grep] →
 *   Phase 1: grep + grep concurrently
 *   Phase 2: write (sequential)
 *   Phase 3: grep (sequential — alone in its batch)
 */
async function* executeToolCallsMixed(
  toolCalls: ToolCall[],
  initialToolResults: ToolResult[],
  options: ToolBatchExecutionOptions,
): AsyncGenerator<AgentEvent, ToolBatchExecutionResult> {
  const eventStream = new EventStream<AgentEvent>();
  const state: ToolEventState = { finalized: false };
  const resultsById = new Map<string, ToolExecutionRecord>();
  // Calls actually handed to a tool. On abort this is what separates "nothing
  // ran, retry freely" from "it may have already happened".
  const dispatchedIds = new Set<string>();
  const abortHandler = () => eventStream.abort(new Error("aborted"));
  options.signal?.addEventListener("abort", abortHandler, { once: true });
  const tracker = createPreemptTracker(options, eventStream, state, resultsById, dispatchedIds);

  // Partition tool calls into phases: each phase is either a group of
  // parallel-safe tools (run concurrently) or a single sequential tool.
  const phases: { parallel: ToolCall[]; sequential: ToolCall | null }[] = [];
  let currentParallel: ToolCall[] = [];
  for (const toolCall of toolCalls) {
    const isSequential = options.toolMap.get(toolCall.name)?.executionMode === "sequential";
    if (isSequential) {
      // Flush accumulated parallel tools before the sequential one
      if (currentParallel.length > 0) {
        phases.push({ parallel: currentParallel, sequential: null });
        currentParallel = [];
      }
      phases.push({ parallel: [], sequential: toolCall });
    } else {
      currentParallel.push(toolCall);
    }
  }
  // Flush trailing parallel tools
  if (currentParallel.length > 0) {
    phases.push({ parallel: currentParallel, sequential: null });
  }

  void (async () => {
    try {
      for (const phase of phases) {
        if (options.signal?.aborted || options.preemptSignal?.aborted || tracker.endRun()) break;
        if (phase.sequential) {
          // A different sequential call can change state (e.g. edit between
          // reads, or cd between identical bash commands). Do not deduplicate
          // across it; consecutive identical calls still run only once.
          const signature = JSON.stringify([
            phase.sequential.name,
            canonicalToolArgs(phase.sequential.args),
          ]);
          if (!options.seenToolCalls.has(signature)) options.seenToolCalls.clear();
          await tracker.run(phase.sequential);
        } else if (phase.parallel.length === 1) {
          // Single parallel tool — no need for Promise.all overhead
          await tracker.run(phase.parallel[0]!);
        } else {
          // Multiple parallel tools — run concurrently
          await Promise.all(phase.parallel.map((toolCall) => tracker.run(toolCall)));
        }
      }
      if (!state.finalized) eventStream.close();
    } catch (err) {
      if (!state.finalized) eventStream.abort(err instanceof Error ? err : new Error(String(err)));
    }
  })();

  let aborted = false;
  try {
    for await (const event of eventStream) {
      yield event;
    }
  } catch (err) {
    if (isAbortError(err) || options.signal?.aborted) {
      aborted = true;
    } else {
      throw err;
    }
  } finally {
    options.signal?.removeEventListener("abort", abortHandler);
    tracker.dispose();
    state.finalized = true;
  }

  const toolResults = buildToolResults(initialToolResults, toolCalls, resultsById, dispatchedIds);
  capToolResults(toolResults, options.maxToolResultChars);
  capTurnToolResults(toolResults, options.maxTurnToolResultChars);
  return {
    toolResults,
    aborted,
    preempted: !aborted && tracker.preempted(),
    endRun: tracker.endRun(),
  };
}

async function* executeToolCallsParallel(
  toolCalls: ToolCall[],
  initialToolResults: ToolResult[],
  options: ToolBatchExecutionOptions,
): AsyncGenerator<AgentEvent, ToolBatchExecutionResult> {
  const eventStream = new EventStream<AgentEvent>();
  const state: ToolEventState = { finalized: false };
  const resultsById = new Map<string, ToolExecutionRecord>();
  // Calls actually handed to a tool. On abort this is what separates "nothing
  // ran, retry freely" from "it may have already happened".
  const dispatchedIds = new Set<string>();
  const abortHandler = () => eventStream.abort(new Error("aborted"));
  options.signal?.addEventListener("abort", abortHandler, { once: true });
  const tracker = createPreemptTracker(options, eventStream, state, resultsById, dispatchedIds);

  Promise.all(toolCalls.map((toolCall) => tracker.run(toolCall)))
    .then(() => {
      if (!state.finalized) eventStream.close();
    })
    .catch((err) => {
      if (!state.finalized) eventStream.abort(err instanceof Error ? err : new Error(String(err)));
    });

  let aborted = false;
  try {
    for await (const event of eventStream) {
      yield event;
    }
  } catch (err) {
    if (isAbortError(err) || options.signal?.aborted) {
      aborted = true;
    } else {
      throw err;
    }
  } finally {
    options.signal?.removeEventListener("abort", abortHandler);
    tracker.dispose();
    state.finalized = true;
  }

  const toolResults = buildToolResults(initialToolResults, toolCalls, resultsById, dispatchedIds);
  capToolResults(toolResults, options.maxToolResultChars);
  capTurnToolResults(toolResults, options.maxTurnToolResultChars);
  return {
    toolResults,
    aborted,
    preempted: !aborted && tracker.preempted(),
    endRun: tracker.endRun(),
  };
}

/**
 * A tool call that never reached its tool. Nothing ran, so nothing changed.
 */
export function cancelledBeforeStartText(name: string): string {
  return `\`${name}\` was cancelled before it started, so it had no effect. Safe to retry.`;
}

/**
 * A tool call that started running and was cut off before reporting back.
 *
 * The distinction from {@link cancelledBeforeStartText} is the whole point: a
 * dispatched `git push`, deploy or MCP call may well have COMPLETED before the
 * abort landed. Telling the model it was "interrupted" reads as "it did not
 * happen", so the model repeats the side effect — or reports to the user that
 * something never ran when it did.
 */
export function indeterminateOutcomeText(name: string): string {
  return (
    `\`${name}\` started running and was cut off before it reported back, so its ` +
    `outcome is UNKNOWN — it may have completed. Check the real state (re-read the ` +
    `file, re-run a status command) before retrying it, and do not tell the user it ` +
    `did not happen.`
  );
}

function buildToolResults(
  initialToolResults: ToolResult[],
  toolCalls: ToolCall[],
  resultsById: Map<string, ToolExecutionRecord>,
  /** Calls handed to their tool. Absent = we could not tell, so assume dispatched. */
  dispatchedIds?: ReadonlySet<string>,
): ToolResult[] {
  const toolResults = [...initialToolResults];
  for (const toolCall of toolCalls) {
    const result = resultsById.get(toolCall.id);
    if (result) {
      toolResults.push({
        type: "tool_result",
        toolCallId: toolCall.id,
        content: result.content,
        isError: result.isError || undefined,
        ...(result.loadedTools?.length ? { loadedTools: result.loadedTools } : {}),
      });
    } else {
      // No record: either the abort landed before this call was dispatched
      // (nothing ran) or after (effects unknown). Only the dispatch ledger
      // can tell those apart, and the two demand opposite behaviour.
      const dispatched = dispatchedIds?.has(toolCall.id) ?? true;
      toolResults.push({
        type: "tool_result",
        toolCallId: toolCall.id,
        content: dispatched
          ? indeterminateOutcomeText(toolCall.name)
          : cancelledBeforeStartText(toolCall.name),
        isError: true,
      });
    }
  }
  return toolResults;
}

export function capToolResults(
  toolResults: ToolResult[],
  maxToolResultChars: number | undefined,
): void {
  if (!maxToolResultChars) return;
  const hardMax = 400_000; // absolute ceiling regardless of context window
  const max = Math.min(maxToolResultChars, hardMax);
  for (const toolResult of toolResults) {
    if (typeof toolResult.content !== "string" || toolResult.content.length <= max) continue;
    const originalChars = toolResult.content.length;
    // Keep 70% head + 30% tail to preserve errors/diagnostics at the end.
    const headChars = Math.floor(max * 0.7);
    const tailChars = max - headChars;
    // Surrogate-safe: a raw char slice can cut an emoji in half and leave a
    // lone surrogate, which makes the whole provider request body invalid JSON.
    const head = sliceHead(toolResult.content, headChars);
    const tail = sliceTail(toolResult.content, tailChars);
    const omitted = originalChars - head.length - tail.length;
    toolResult.content = head + `\n\n[... ${omitted} characters omitted ...]\n\n` + tail;
    // Mark the divergence: the model + persistent transcript now hold this
    // trimmed content, but the tool_call_end event already carried the full one.
    toolResult.capped = {
      originalChars,
      keptChars: toolResult.content.length,
      scope: "per-result",
    };
  }
}

/**
 * Aggregate per-turn budget across every tool result in one assistant turn.
 * A single result is bounded by per-tool truncation and `maxToolResultChars`,
 * but a wide parallel fan-out (8+ reads/bash calls) can still inject 100k+
 * uncached tokens in one turn. Water-filling: small results keep their full
 * size; only the largest results share what remains of the budget.
 */
export function capTurnToolResults(
  toolResults: ToolResult[],
  maxTurnToolResultChars: number | undefined,
): void {
  if (!maxTurnToolResultChars) return;
  const textResults = toolResults.filter(
    (toolResult): toolResult is ToolResult & { content: string } =>
      typeof toolResult.content === "string",
  );
  const total = textResults.reduce((sum, toolResult) => sum + toolResult.content.length, 0);
  if (total <= maxTurnToolResultChars) return;

  // Water-filling allocation: process results smallest-first; each takes
  // min(own size, fair share of what's left), releasing unused budget to the
  // larger results behind it.
  const bySize = [...textResults].sort((a, b) => a.content.length - b.content.length);
  let remaining = maxTurnToolResultChars;
  let left = bySize.length;
  for (const toolResult of bySize) {
    const fairShare = Math.floor(remaining / left);
    left--;
    if (toolResult.content.length <= fairShare) {
      remaining -= toolResult.content.length;
      continue;
    }
    remaining -= fairShare;
    const originalChars = toolResult.content.length;
    // Keep 70% head + 30% tail so errors/diagnostics at the end survive.
    const headChars = Math.floor(fairShare * 0.7);
    const tailChars = fairShare - headChars;
    const omitted = originalChars - fairShare;
    toolResult.content =
      sliceHead(toolResult.content, headChars) +
      `\n\n[... ${omitted} characters trimmed: this turn's combined tool results exceeded the ` +
      `per-turn budget. Re-run this call alone with narrower filters or offset/limit if you ` +
      `need the omitted content ...]\n\n` +
      sliceTail(toolResult.content, tailChars);
    // Mark the divergence (per-turn budget). Preserve an existing per-result
    // marker's originalChars so the full pre-any-trim size stays visible.
    toolResult.capped = {
      originalChars: toolResult.capped?.originalChars ?? originalChars,
      keptChars: toolResult.content.length,
      scope: "per-turn",
    };
  }
}

function normalizeToolResult(raw: ToolExecuteResult): StructuredToolResult {
  return typeof raw === "string" ? { content: raw } : raw;
}

/** Flatten tool result content to a plain-text preview for the tool_call_end event.
 *  Image blocks become a "[image]" placeholder so the UI has something to render. */
function toolResultPreview(content: ToolResultContent): string {
  if (typeof content === "string") return content;
  return content
    .map((block) => (block.type === "text" ? block.text : `[${block.type} ${block.mediaType}]`))
    .join("\n");
}

function truncateToolResultText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const tailChars = Math.min(Math.floor(maxChars * 0.3), 20_000);
  const headChars = Math.max(maxChars - tailChars, 0);
  const head = sliceHead(text, headChars);
  const tail = sliceTail(text, tailChars);
  const omitted = text.length - head.length - tail.length;
  return `${head}\n\n[... ${omitted} characters omitted after context overflow ...]\n\n${tail}`;
}

function truncateOversizedToolResults(messages: Message[], maxChars: number): boolean {
  if (maxChars <= 0) return false;
  let changed = false;
  for (const msg of messages) {
    if (msg.role !== "tool" || !Array.isArray(msg.content)) continue;
    const results = msg.content as ToolResult[];
    for (const result of results) {
      if (typeof result.content === "string") {
        const truncated = truncateToolResultText(result.content, maxChars);
        if (truncated !== result.content) {
          result.content = truncated;
          changed = true;
        }
      } else {
        for (const block of result.content) {
          if (block.type !== "text") continue;
          const truncated = truncateToolResultText(block.text, maxChars);
          if (truncated !== block.text) {
            block.text = truncated;
            changed = true;
          }
        }
      }
    }
  }
  return changed;
}

function extractToolCalls(content: string | ContentPart[]): ToolCall[] {
  if (typeof content === "string") return [];
  return content.filter((part): part is ToolCall => part.type === "tool_call");
}

/**
 * Remove orphaned server_tool_use blocks from the last assistant message.
 * When a stream is aborted mid-server-tool (e.g. web_search), the assistant
 * message may contain a server_tool_call without a matching server_tool_result.
 * The API rejects the next request if these are unmatched.
 */
function sanitizeOrphanedServerTools(messages: Message[]): void {
  // Find the last assistant message
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i]!;
    if (msg.role !== "assistant") continue;
    if (typeof msg.content === "string" || !Array.isArray(msg.content)) break;

    // Collect server_tool_call ids and matched server_tool_result ids
    const serverToolIds = new Set<string>();
    const resultToolIds = new Set<string>();
    for (const part of msg.content) {
      if (part.type === "server_tool_call") serverToolIds.add(part.id);
      if (part.type === "server_tool_result") resultToolIds.add(part.toolUseId);
    }

    // Find unmatched server_tool_call blocks
    const orphanedIds = new Set<string>();
    for (const id of serverToolIds) {
      if (!resultToolIds.has(id)) orphanedIds.add(id);
    }

    if (orphanedIds.size === 0) break;

    // Strip orphaned server_tool_call blocks from the content
    const filtered = msg.content.filter(
      (part) => !(part.type === "server_tool_call" && orphanedIds.has(part.id)),
    );

    if (filtered.length === 0) {
      // Nothing left — remove the entire message
      messages.splice(i, 1);
    } else {
      (msg as { content: ContentPart[] }).content = filtered;
    }
    break;
  }
}

/**
 * Ensure every assistant message with tool_call blocks is immediately followed
 * by a tool message with matching tool_result entries. This prevents Anthropic
 * API 400 errors ("tool_use ids found without tool_result blocks immediately
 * after") that can occur after compaction, session restore, or abort recovery.
 *
 * Repairs in-place by inserting synthetic tool_result messages where needed.
 */
/** Text characters across messages (string content, text parts, string results). */
function countMessageChars(messages: readonly Message[]): number {
  let chars = 0;
  for (const m of messages) {
    if (typeof m.content === "string") chars += m.content.length;
    else if (Array.isArray(m.content)) {
      for (const p of m.content) {
        if ("text" in p && typeof p.text === "string") chars += p.text.length;
        if ("content" in p && typeof p.content === "string") chars += p.content.length;
      }
    }
  }
  return chars;
}

export function repairToolPairingAdjacent(messages: Message[]): void {
  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i]!;
    if (msg.role !== "assistant") continue;
    if (typeof msg.content === "string" || !Array.isArray(msg.content)) continue;

    const orphanCalls = (msg.content as ContentPart[])
      .filter((p) => p.type === "tool_call")
      .map((p) => p as ContentPart & { type: "tool_call"; id: string; name: string });
    if (orphanCalls.length === 0) continue;

    // A result is missing here after compaction, session restore or abort
    // recovery — all of which discard whether the tool ever ran. Unknown is the
    // only honest answer, and it is the safe one: it stops the model repeating
    // a side effect that may already have landed.
    const repaired = (call: { id: string; name: string }): ToolResult => ({
      type: "tool_result",
      toolCallId: call.id,
      content: indeterminateOutcomeText(call.name),
      isError: true,
    });

    const next = messages[i + 1];
    if (next?.role === "tool" && Array.isArray(next.content)) {
      // Tool message exists — check for missing results
      const existingIds = new Set((next.content as ToolResult[]).map((r) => r.toolCallId));
      for (const call of orphanCalls) {
        if (!existingIds.has(call.id)) (next.content as ToolResult[]).push(repaired(call));
      }
    } else {
      // No tool message follows — insert a synthetic one
      messages.splice(i + 1, 0, { role: "tool" as const, content: orphanCalls.map(repaired) });
    }
  }

  // Reverse repair: strip tool_result entries whose tool_use_id has no matching
  // tool_call in the preceding assistant message. This can happen when compaction
  // or stall recovery removes an assistant message but leaves its tool_result behind.
  const toolCallIdSet = new Set<string>();
  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i]!;
    if (msg.role === "assistant" && Array.isArray(msg.content)) {
      for (const p of msg.content as ContentPart[]) {
        if (p.type === "tool_call") toolCallIdSet.add((p as ToolCall).id);
      }
    }
    if (msg.role === "tool" && Array.isArray(msg.content)) {
      const results = msg.content as ToolResult[];
      const filtered = results.filter((r) => toolCallIdSet.has(r.toolCallId));
      if (filtered.length === 0) {
        // Entire tool message is orphaned — remove it
        messages.splice(i, 1);
        i--;
      } else if (filtered.length < results.length) {
        (msg as { content: ToolResult[] }).content = filtered;
      }
    }
  }
}

/**
 * Strip thinking / redacted_thinking content from every assistant message in
 * place. Last-resort recovery when Anthropic rejects the request for a
 * thinking-block integrity violation (e.g. a corrupt signature from an
 * interrupted stream). Reasoning text is preserved as a plain text block so no
 * conversational context is lost; tool_call/tool_result pairing is untouched.
 */
function stripThinkingBlocks(messages: Message[]): void {
  for (const msg of messages) {
    if (msg.role !== "assistant" || !Array.isArray(msg.content)) continue;
    const next: ContentPart[] = [];
    for (const part of msg.content as ContentPart[]) {
      if (part.type === "thinking") {
        if (part.text) next.push({ type: "text", text: part.text });
        continue;
      }
      if (part.type === "raw") {
        const t = (part.data as { type?: string }).type;
        if (t === "thinking" || t === "redacted_thinking") continue;
      }
      next.push(part);
    }
    (msg as { content: ContentPart[] }).content = next;
  }
}
