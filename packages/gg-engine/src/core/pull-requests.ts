/**
 * The GitHub pull requests an agent opened, read from its own tool calls so the
 * app can show a card for each: `gh pr create` (also when the PR already
 * existed), a `gh api` POST to `/pulls`, and an MCP `create_pull_request` tool.
 */

const PR_CREATE = /\bgh\s+pr\s+create\b/;
const GH_API = /\bgh\s+api\b/;
// The create-PR endpoint itself, not `/pulls/N/...` (comments, reviews, merges).
const PULLS_PATH = /(?:^|[\s'"/])repos\/[^/\s'"]+\/[^/\s'"]+\/pulls(?=$|[\s'"?])/m;
const METHOD = /(?:-X\s*|--method[=\s]+)['"]?([A-Za-z]+)/;
const FIELD_FLAG = /(?:^|\s)(?:-[fF]|--field|--raw-field|--input)(?=[\s=]|$)/;
// A PR page link, not a sub-page or an anchor inside one.
const PR_URL = /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+(?![\w/#-])/g;
const HTML_URL = /"html_url"\s*:\s*"(https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+)"/;
const EXIT_CODE = /^Exit code: (\S+)/;

function lastPrUrl(text: string): string | null {
  return [...text.matchAll(PR_URL)].at(-1)?.[0] ?? null;
}

/** The created PR in an API response: its own `html_url`, else the one bare link. */
function createdPrUrl(text: string): string | null {
  const html = HTML_URL.exec(text);
  if (html) return html[1]!;
  const links = new Set([...text.matchAll(PR_URL)].map((m) => m[0]));
  return links.size === 1 ? [...links][0]! : null;
}

function isGhApiCreate(command: string): boolean {
  if (!GH_API.test(command) || !PULLS_PATH.test(command)) return false;
  const method = METHOD.exec(command)?.[1]?.toUpperCase();
  if (method !== undefined) return method === "POST";
  // gh api switches to POST once it is given fields.
  return FIELD_FLAG.test(command);
}

/** Pure: the PR link a finished tool call opened (or found already open), if any. */
export function pullRequestFromToolCall(
  name: string,
  args: Record<string, unknown>,
  result: string,
  isError: boolean,
): string | null {
  if (isError || !result) return null;
  if (name === "bash") {
    const command = typeof args.command === "string" ? args.command : "";
    if (PR_CREATE.test(command)) {
      const exit = EXIT_CODE.exec(result)?.[1];
      // A failed create only names a real PR when it already existed.
      if (exit !== undefined && exit !== "0" && !/already exists/i.test(result)) return null;
      // gh prints the PR's link last.
      return lastPrUrl(result);
    }
    if (isGhApiCreate(command)) {
      const exit = EXIT_CODE.exec(result)?.[1];
      if (exit !== undefined && exit !== "0") return null;
      return createdPrUrl(result);
    }
    return null;
  }
  if (/create_pull_request$/.test(name)) return createdPrUrl(result);
  return null;
}

/** Pairs tool_call_start/tool_call_end by id and keeps the PRs the calls opened, in order. */
export class PullRequestRecorder {
  private readonly pending = new Map<string, { name: string; args: Record<string, unknown> }>();
  private urls: string[] = [];

  start(toolCallId: unknown, name: unknown, args: unknown): void {
    if (typeof toolCallId !== "string" || !toolCallId || typeof name !== "string") return;
    const toolArgs = args && typeof args === "object" ? (args as Record<string, unknown>) : {};
    this.pending.set(toolCallId, { name, args: toolArgs });
  }

  /** The PR this call opened, if it opened one. */
  end(toolCallId: unknown, result: unknown, isError: unknown): string | null {
    if (typeof toolCallId !== "string") return null;
    const call = this.pending.get(toolCallId);
    if (!call) return null;
    this.pending.delete(toolCallId);
    const text = typeof result === "string" ? result : "";
    const url = pullRequestFromToolCall(call.name, call.args, text, Boolean(isError));
    if (url) this.urls = [...this.urls.filter((u) => u !== url), url];
    return url;
  }

  /** Every PR opened so far, oldest first; the same PR twice keeps its latest place. */
  list(): string[] {
    return [...this.urls];
  }

  reset(): void {
    this.pending.clear();
    this.urls = [];
  }
}
