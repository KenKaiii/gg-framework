// Some OpenAI-compatible models (Qwen, Hermes-style local models, Claude
// distills) write tool calls as text instead of the structured `tool_calls`
// field. These helpers hold that markup back while streaming and turn it into
// real calls at the end, so the agent runs them and the user never sees XML.

/** A tool's JSON schema, by name: only calls naming one of these are run. */
export type TextToolSchemas = ReadonlyMap<string, Record<string, unknown> | undefined>;

export interface TextToolCall {
  name: string;
  args: Record<string, unknown>;
}

const OPENERS = ["<tool_call>", "<function_calls>", "<invoke "] as const;
const FENCE = "```";

/**
 * Streaming: passes text through until a `<` that could open tool-call markup,
 * then holds it until it either can't (released as text) or does (everything
 * from there is held for `flush`). Code fences are never held.
 */
export class TextToolCallFilter {
  private candidate = "";
  private block = "";
  private inBlock = false;
  private inFence = false;
  private backticks = 0;

  /** Text safe to show now. */
  push(chunk: string): string {
    let out = "";
    for (const ch of chunk) out += this.feed(ch);
    return out;
  }

  /** Everything still held: a tool-call block and what followed it, or a partial opener. */
  flush(): string {
    const held = this.block + this.candidate;
    this.block = "";
    this.candidate = "";
    this.inBlock = false;
    return held;
  }

  private feed(ch: string): string {
    if (this.inBlock) {
      this.block += ch;
      return "";
    }
    if (this.candidate) {
      const next = this.candidate + ch;
      const opener = OPENERS.find((o) => next.startsWith(o));
      if (opener) {
        this.inBlock = true;
        this.block = next;
        this.candidate = "";
        return "";
      }
      if (OPENERS.some((o) => o.startsWith(next))) {
        this.candidate = next;
        return "";
      }
      // Not markup after all: release the `<` and re-read the rest.
      this.candidate = "";
      let out = this.emit("<");
      for (const c of next.slice(1)) out += this.feed(c);
      return out;
    }
    if (ch === "<" && !this.inFence) {
      this.candidate = "<";
      return "";
    }
    return this.emit(ch);
  }

  private emit(text: string): string {
    for (const ch of text) {
      this.backticks = ch === "`" ? this.backticks + 1 : 0;
      if (this.backticks === 3) {
        this.inFence = !this.inFence;
        this.backticks = 0;
      }
    }
    return text;
  }
}

const BLOCK =
  /<tool_call>([\s\S]*?)<\/tool_call>|<function_calls>([\s\S]*?)<\/function_calls>|<invoke\s+name="([^"]+)"\s*>([\s\S]*?)<\/invoke>/g;
const INVOKE = /<invoke\s+name="([^"]+)"\s*>([\s\S]*?)<\/invoke>/g;
const NAMED_PARAM = /<parameter\s+name="([^"]+)"\s*>([\s\S]*?)<\/parameter>/g;
const QWEN_FUNCTION = /^<function=([^>\s]+)>([\s\S]*?)<\/function>$/;
const QWEN_PARAM = /<parameter=([^>\s]+)>([\s\S]*?)<\/parameter>/g;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function fenceOpenAt(text: string, index: number): boolean {
  return text.slice(0, index).split(FENCE).length % 2 === 0;
}

/** One newline either side of a value is layout, not content. */
function unwrapValue(raw: string): string {
  return raw.replace(/^\r?\n/, "").replace(/\r?\n$/, "");
}

function schemaType(schema: Record<string, unknown> | undefined, key: string): string | undefined {
  const props = schema?.properties;
  const prop = isObject(props) ? props[key] : undefined;
  if (!isObject(prop)) return undefined;
  const type = prop.type;
  if (typeof type === "string") return type;
  if (Array.isArray(type))
    return type.find((t): t is string => typeof t === "string" && t !== "null");
  return undefined;
}

/** Pure: a text parameter as the tool's schema expects it (number, boolean, JSON). */
export function coerceParam(
  value: string,
  schema: Record<string, unknown> | undefined,
  key: string,
): unknown {
  const type = schemaType(schema, key);
  const trimmed = value.trim();
  if (type === "number" || type === "integer") {
    const n = Number(trimmed);
    return trimmed !== "" && Number.isFinite(n) ? n : value;
  }
  if (type === "boolean") {
    if (trimmed === "true") return true;
    if (trimmed === "false") return false;
    return value;
  }
  if (type === "object" || type === "array") {
    try {
      return JSON.parse(trimmed) as unknown;
    } catch {
      return value;
    }
  }
  return value;
}

function paramsFrom(
  body: string,
  pattern: RegExp,
  schema: Record<string, unknown> | undefined,
): Record<string, unknown> {
  const args: Record<string, unknown> = {};
  for (const m of body.matchAll(pattern)) {
    const key = m[1]!;
    args[key] = coerceParam(unwrapValue(m[2]!), schema, key);
  }
  return args;
}

function parseToolCallBody(body: string, tools: TextToolSchemas): TextToolCall | null {
  const trimmed = body.trim();
  if (trimmed.startsWith("{")) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return null;
    }
    if (!isObject(parsed) || typeof parsed.name !== "string") return null;
    let args: unknown = parsed.arguments ?? parsed.parameters ?? {};
    if (typeof args === "string") {
      try {
        args = JSON.parse(args) as unknown;
      } catch {
        return null;
      }
    }
    return isObject(args) ? { name: parsed.name, args } : null;
  }
  const fn = QWEN_FUNCTION.exec(trimmed);
  if (!fn) return null;
  const name = fn[1]!;
  return { name, args: paramsFrom(fn[2]!, QWEN_PARAM, tools.get(name)) };
}

function parseInvokes(body: string, tools: TextToolSchemas): TextToolCall[] | null {
  const calls: TextToolCall[] = [];
  let rest = body;
  for (const m of body.matchAll(INVOKE)) {
    const name = m[1]!;
    calls.push({ name, args: paramsFrom(m[2]!, NAMED_PARAM, tools.get(name)) });
    rest = rest.replace(m[0], "");
  }
  // Anything but whitespace left over means it wasn't only calls.
  return calls.length > 0 && rest.trim() === "" ? calls : null;
}

/**
 * Pure: the tool calls written as text in `text`, and the text without them.
 * A block naming an unknown tool, or one that doesn't parse, stays as text;
 * blocks inside code fences are never read.
 */
export function parseTextToolCalls(
  text: string,
  tools: TextToolSchemas,
): { text: string; calls: TextToolCall[] } {
  const calls: TextToolCall[] = [];
  let kept = "";
  let last = 0;
  for (const m of text.matchAll(BLOCK)) {
    const index = m.index ?? 0;
    if (fenceOpenAt(text, index)) continue;
    let found: TextToolCall[] | null;
    if (m[1] !== undefined) {
      const call = parseToolCallBody(m[1], tools);
      found = call ? [call] : null;
    } else if (m[2] !== undefined) {
      found = parseInvokes(m[2], tools);
    } else {
      const name = m[3]!;
      found = [{ name, args: paramsFrom(m[4]!, NAMED_PARAM, tools.get(name)) }];
    }
    if (!found || !found.every((c) => tools.has(c.name))) continue;
    calls.push(...found);
    kept += text.slice(last, index);
    last = index + m[0].length;
  }
  if (calls.length === 0) return { text, calls };
  kept += text.slice(last);
  return { text: kept.replace(/\n{3,}/g, "\n\n").trim(), calls };
}
