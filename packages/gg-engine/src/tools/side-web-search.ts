import { stream, type ServerToolDefinition, type Usage } from "@kenkaiiii/gg-ai";
import { getAuthStorageKeys, type AuthStorage } from "@kenkaiiii/gg-core";
import { claudeCodeComplete, type ClaudeCodeProcess } from "../core/claude-code/complete.js";
import { assistantText } from "../core/claude-code/events.js";
import { checkUrlPolicy, withNetworkPolicy, type GetNetworkPolicy } from "../core/network-guard.js";
import { awaitWithSignal, passesDomainFilters } from "./web-search.js";

export interface SideSearchRequest {
  transportSessionId?: string;
  query: string;
  maxResults: number;
  includeDomains: string[];
  excludeDomains: string[];
  timeRange?: "day" | "week" | "month" | "year";
  signal: AbortSignal;
  getNetworkPolicy?: GetNetworkPolicy;
}

export interface SideSearchResult {
  engine?: "anthropic" | "openai";
  text: string;
  usage: Usage;
  model: string;
}

/** Returns null when the session's provider has no side search (the caller falls back). */
export type SideWebSearch = (request: SideSearchRequest) => Promise<SideSearchResult | null>;

export interface SideSearchCredentials {
  apiKey: string;
  baseUrl?: string;
}

// Anthropic's server search runs in its own small request so the result pages
// (11–20k tokens each in agent-race) never enter the main model's context.
export const SIDE_SEARCH_MODEL = "claude-haiku-5-5";
const SUMMARY_MAX_CHARS = 2_000;

interface WebSearchHit {
  title: string;
  url: string;
  pageAge?: string;
}

function hitsOf(data: unknown): WebSearchHit[] {
  const block = data as { type?: unknown; content?: unknown; error_code?: unknown } | undefined;
  if (block?.type !== "web_search_tool_result") return [];
  const content = block.content as { type?: unknown; error_code?: unknown } | unknown[] | undefined;
  if (!Array.isArray(content)) {
    const code = (content as { error_code?: unknown } | undefined)?.error_code;
    throw new Error(`web search failed: ${typeof code === "string" ? code : "unknown error"}`);
  }
  const hits: WebSearchHit[] = [];
  for (const item of content) {
    const r = item as { type?: unknown; title?: unknown; url?: unknown; page_age?: unknown };
    if (r.type !== "web_search_result" || typeof r.url !== "string") continue;
    hits.push({
      title: typeof r.title === "string" ? r.title : r.url,
      url: r.url,
      ...(typeof r.page_age === "string" ? { pageAge: r.page_age } : {}),
    });
  }
  return hits;
}

export function formatSideSearch(
  query: string,
  hits: WebSearchHit[],
  summary: string,
  maxResults: number,
  provider: "Anthropic" | "OpenAI" = "Anthropic",
): string {
  const shown = hits.slice(0, maxResults);
  let out = `Web search results for: "${query}"\n\n`;
  shown.forEach((hit, i) => {
    out += `${i + 1}. [${hit.title}](${hit.url})${hit.pageAge ? ` · ${hit.pageAge}` : ""}\n`;
  });
  const trimmed = summary.trim();
  if (trimmed) {
    const capped =
      trimmed.length > SUMMARY_MAX_CHARS ? `${trimmed.slice(0, SUMMARY_MAX_CHARS)}…` : trimmed;
    out += `\nSummary of the results:\n${capped}\n`;
  }
  out += `\n(${shown.length} results via ${provider} web search; open a page with web_fetch for details)`;
  return out;
}

const endpoint = "https://api.openai.com/v1/responses";
const MAX_NATIVE_LOOKUPS = 100;
interface NativeLookup {
  result: Promise<SideSearchResult | null>;
  controller: AbortController;
  waiters: number;
  charged: boolean;
  expiresAt: number;
}
const lookups = new Map<string, NativeLookup>();

async function sharedLookup(
  request: SideSearchRequest,
  key: string,
  run: (signal: AbortSignal) => Promise<SideSearchResult | null>,
) {
  const now = Date.now();
  for (const [id, lookup] of lookups) {
    if (lookup.expiresAt <= now) lookups.delete(id);
  }
  let lookup = lookups.get(key);
  if (!lookup) {
    if (lookups.size >= MAX_NATIVE_LOOKUPS) {
      const oldest = [...lookups].find(([, entry]) => entry.waiters === 0);
      if (!oldest) return run(request.signal);
      lookups.delete(oldest[0]);
    }
    const controller = new AbortController();
    lookup = {
      controller,
      waiters: 0,
      charged: false,
      expiresAt: Infinity,
      result: run(controller.signal),
    };
    lookups.set(key, lookup);
  }
  lookup.waiters++;
  try {
    const value = await awaitWithSignal(lookup.result, request.signal);
    request.signal.throwIfAborted();
    if (!value || checkUrlPolicy(endpoint, request.getNetworkPolicy)) return null;
    // A shared response represents one provider charge, even for concurrent callers.
    if (lookup.charged) return { ...value, usage: { inputTokens: 0, outputTokens: 0 } };
    lookup.charged = true;
    lookup.expiresAt = Date.now() + 60_000;
    return value;
  } finally {
    if (--lookup.waiters === 0 && !lookup.charged) {
      lookup.controller.abort();
      lookups.delete(key);
    }
  }
}

export async function runChatGPTWebSearch(
  request: SideSearchRequest,
  model: string,
  auth: Pick<AuthStorage, "resolveCredentials">,
  baseUrl?: string,
): Promise<SideSearchResult | null> {
  request.signal.throwIfAborted();
  if (checkUrlPolicy(endpoint, request.getNetworkPolicy)) return null;
  // Resolve on each search: the plan can run out and switch to a metered key mid-session.
  const creds = await auth.resolveCredentials("openai", {
    storageKeys: getAuthStorageKeys("openai", model),
  });
  const base = baseUrl ?? creds.baseUrl;
  if (!creds.accountId || (base && `${base.replace(/\/+$/, "")}/responses` !== endpoint))
    return null;

  request.signal.throwIfAborted();
  if (checkUrlPolicy(endpoint, request.getNetworkPolicy)) return null;
  const accountId = creds.accountId;
  const run = (signal: AbortSignal) =>
    fetchChatGPTSearch({ ...request, signal }, model, accountId, creds.accessToken);
  if (!request.transportSessionId) return run(request.signal);
  const key = JSON.stringify([
    request.transportSessionId,
    accountId,
    model,
    request.query,
    request.includeDomains,
    request.excludeDomains,
    request.timeRange,
    request.maxResults,
    request.getNetworkPolicy?.(),
  ]);
  return sharedLookup(request, key, run);
}

async function fetchChatGPTSearch(
  request: SideSearchRequest,
  model: string,
  accountId: string,
  apiKey: string,
): Promise<SideSearchResult | null> {
  const { includeDomains, excludeDomains, timeRange, maxResults } = request;
  const filters = includeDomains.length
    ? { allowed_domains: includeDomains }
    : excludeDomains.length
      ? { blocked_domains: excludeDomains }
      : undefined;
  const recency = timeRange ? ` Prefer results from the past ${timeRange}.` : "";
  const response = await withNetworkPolicy(
    endpoint,
    request.getNetworkPolicy,
    AbortSignal.any([request.signal, AbortSignal.timeout(30_000)]),
    async (signal) =>
      stream({
        provider: "openai",
        model,
        apiKey,
        accountId,
        transportSessionId: request.transportSessionId,
        messages: [
          {
            role: "user",
            content:
              `Search the web once for: ${request.query}${recency}\n\n` +
              `Summarize the relevant facts in at most 150 words. Cite up to ${maxResults} sources inline with Markdown links.`,
          },
        ],
        thinking: "low",
        serverTools: [{ type: "web_search", name: "web_search", filters }],
        toolChoice: "required",
        signal,
      }).response,
  );
  if (response.stopReason !== "end_turn" || !response.webSearchSources?.length) return null;
  const hits = response.webSearchSources.filter(
    (hit) =>
      /^https?:\/\//i.test(hit.url) && URL.canParse(hit.url) && passesDomainFilters(hit, request),
  );
  if (!hits.length) return null;
  // A generated summary can link to pages missing from the provider's source list.
  const summary = filters ? "" : assistantText(response.message.content);
  return {
    engine: "openai",
    text: formatSideSearch(request.query, hits, summary, maxResults, "OpenAI"),
    usage: response.usage,
    model,
  };
}

export async function runSideWebSearch(
  request: SideSearchRequest,
  credentials: SideSearchCredentials,
): Promise<SideSearchResult> {
  const searchTool: ServerToolDefinition = {
    type: "web_search_20250305",
    name: "web_search",
    max_uses: 1,
    ...(request.includeDomains.length > 0 ? { allowed_domains: request.includeDomains } : {}),
    ...(request.excludeDomains.length > 0 ? { blocked_domains: request.excludeDomains } : {}),
  };
  const recency = request.timeRange ? ` Prefer results from the past ${request.timeRange}.` : "";
  const result = stream({
    provider: "anthropic",
    model: SIDE_SEARCH_MODEL,
    messages: [
      {
        role: "user",
        content:
          `Search the web once for: ${request.query}${recency}\n\n` +
          "Then state, in at most 150 words, the facts from the results that answer the query, " +
          "naming the result title each fact comes from. No preamble.",
      },
    ],
    serverTools: [searchTool],
    maxTokens: 1_024,
    apiKey: credentials.apiKey,
    ...(credentials.baseUrl ? { baseUrl: credentials.baseUrl } : {}),
    signal: request.signal,
  });
  const response = await result.response;
  const content = response.message.content;
  const parts = typeof content === "string" ? [{ type: "text" as const, text: content }] : content;
  const hits: WebSearchHit[] = [];
  let summary = "";
  for (const part of parts) {
    if (part.type === "server_tool_result") hits.push(...hitsOf(part.data));
    else if (part.type === "text") summary += part.text;
  }
  return {
    text: formatSideSearch(request.query, hits, summary, request.maxResults),
    usage: response.usage,
    model: SIDE_SEARCH_MODEL,
  };
}

/** Hits from Claude Code's `WebSearch` output (`results[].content[]`). */
export function claudeCodeSearchHits(outputs: readonly unknown[]): WebSearchHit[] {
  const hits: WebSearchHit[] = [];
  for (const output of outputs) {
    const results = (output as { results?: unknown } | null | undefined)?.results;
    if (!Array.isArray(results)) continue;
    for (const result of results) {
      const content = (result as { content?: unknown } | null)?.content;
      if (!Array.isArray(content)) continue;
      for (const item of content) {
        const r = item as { title?: unknown; url?: unknown };
        if (typeof r.url !== "string") continue;
        hits.push({ title: typeof r.title === "string" ? r.title : r.url, url: r.url });
      }
    }
  }
  return hits;
}

/** The summary Claude Code's `WebSearch` already wrote from those hits (`results[]` strings). */
export function claudeCodeSearchSummary(outputs: readonly unknown[]): string {
  return outputs
    .flatMap((output) => {
      const results = (output as { results?: unknown } | null | undefined)?.results;
      return Array.isArray(results) ? results.filter((r) => typeof r === "string") : [];
    })
    .join("\n\n");
}

/** The same side search on a Claude subscription, through Claude Code's WebSearch tool. */
export async function runSideWebSearchViaClaudeCode(
  request: SideSearchRequest,
  process: ClaudeCodeProcess,
): Promise<SideSearchResult> {
  const domains = [
    request.includeDomains.length > 0
      ? ` Only use these domains (allowed_domains): ${request.includeDomains.join(", ")}.`
      : "",
    request.excludeDomains.length > 0
      ? ` Exclude these domains (blocked_domains): ${request.excludeDomains.join(", ")}.`
      : "",
  ].join("");
  const recency = request.timeRange ? ` Prefer results from the past ${request.timeRange}.` : "";
  const response = await claudeCodeComplete({
    ...process,
    model: SIDE_SEARCH_MODEL,
    messages: [
      {
        role: "user",
        content:
          `Use the WebSearch tool once for: ${request.query}${domains}${recency}\n\n` +
          "No preamble.",
      },
    ],
    builtinTools: ["WebSearch"],
    // One turn: the tool's own output holds the links and a summary of them. A
    // second turn only rewrote that summary, for 3-6s of every search.
    maxTurns: 1,
    signal: request.signal,
  });
  const hits = claudeCodeSearchHits(response.toolOutputs);
  const summary = claudeCodeSearchSummary(response.toolOutputs);
  // Throwing hands the query to the caller's engine search.
  if (hits.length === 0 && !summary.trim()) throw new Error("Claude Code returned no results");
  return {
    text: formatSideSearch(request.query, hits, summary, request.maxResults),
    usage: response.usage,
    model: SIDE_SEARCH_MODEL,
  };
}
