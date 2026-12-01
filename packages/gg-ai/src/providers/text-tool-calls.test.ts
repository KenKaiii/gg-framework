import { describe, expect, it } from "vitest";
import { TextToolCallFilter, coerceParam, parseTextToolCalls } from "./text-tool-calls.js";

const tools = new Map<string, Record<string, unknown> | undefined>([
  [
    "bash",
    {
      type: "object",
      properties: { command: { type: "string" }, timeout: { type: "number" } },
    },
  ],
  [
    "edit",
    {
      type: "object",
      properties: {
        path: { type: "string" },
        replace_all: { type: ["boolean", "null"] },
        edits: { type: "array" },
      },
    },
  ],
]);

function stream(chunks: string[]): { shown: string; held: string } {
  const filter = new TextToolCallFilter();
  let shown = "";
  for (const c of chunks) shown += filter.push(c);
  return { shown, held: filter.flush() };
}

describe("parseTextToolCalls", () => {
  it("reads Hermes-style JSON calls", () => {
    const text =
      'Let me look.\n<tool_call>\n{"name": "bash", "arguments": {"command": "ls -la"}}\n</tool_call>';
    expect(parseTextToolCalls(text, tools)).toEqual({
      text: "Let me look.",
      calls: [{ name: "bash", args: { command: "ls -la" } }],
    });
  });

  it("reads JSON arguments sent as a string", () => {
    const text = '<tool_call>{"name":"bash","arguments":"{\\"command\\":\\"pwd\\"}"}</tool_call>';
    expect(parseTextToolCalls(text, tools).calls).toEqual([
      { name: "bash", args: { command: "pwd" } },
    ]);
  });

  it("reads Qwen-style function blocks and coerces parameters by schema", () => {
    const text =
      "<tool_call>\n<function=bash>\n<parameter=command>\nnpm test\n</parameter>\n<parameter=timeout>\n30\n</parameter>\n</function>\n</tool_call>";
    expect(parseTextToolCalls(text, tools)).toEqual({
      text: "",
      calls: [{ name: "bash", args: { command: "npm test", timeout: 30 } }],
    });
  });

  it("reads function_calls / invoke blocks, several at once", () => {
    const text = [
      "Two things.",
      "<function_calls>",
      '<invoke name="bash"><parameter name="command">git status</parameter></invoke>',
      '<invoke name="edit"><parameter name="path">a.ts</parameter><parameter name="replace_all">true</parameter><parameter name="edits">[{"old":"a","new":"b"}]</parameter></invoke>',
      "</function_calls>",
    ].join("\n");
    expect(parseTextToolCalls(text, tools)).toEqual({
      text: "Two things.",
      calls: [
        { name: "bash", args: { command: "git status" } },
        {
          name: "edit",
          args: { path: "a.ts", replace_all: true, edits: [{ old: "a", new: "b" }] },
        },
      ],
    });
  });

  it("reads a bare invoke block", () => {
    const text = '<invoke name="bash">\n<parameter name="command">ls</parameter>\n</invoke>';
    expect(parseTextToolCalls(text, tools).calls).toEqual([
      { name: "bash", args: { command: "ls" } },
    ]);
  });

  it("leaves unknown tools and malformed blocks as text", () => {
    const unknown = '<tool_call>{"name": "rm_everything", "arguments": {}}</tool_call>';
    expect(parseTextToolCalls(unknown, tools)).toEqual({ text: unknown, calls: [] });
    const broken = '<tool_call>{"name": "bash", "arguments": {</tool_call>';
    expect(parseTextToolCalls(broken, tools)).toEqual({ text: broken, calls: [] });
    const unclosed = '<tool_call>{"name": "bash", "arguments": {"command": "ls"}}';
    expect(parseTextToolCalls(unclosed, tools).calls).toEqual([]);
  });

  it("never reads blocks inside code fences", () => {
    const text =
      'Models write this:\n```xml\n<tool_call>{"name": "bash", "arguments": {"command": "ls"}}</tool_call>\n```';
    expect(parseTextToolCalls(text, tools)).toEqual({ text, calls: [] });
  });
});

describe("coerceParam", () => {
  it("keeps the text when it doesn't fit the schema", () => {
    expect(coerceParam("abc", tools.get("bash"), "timeout")).toBe("abc");
    expect(coerceParam("yes", tools.get("edit"), "replace_all")).toBe("yes");
    expect(coerceParam("[oops", tools.get("edit"), "edits")).toBe("[oops");
    expect(coerceParam("42", undefined, "anything")).toBe("42");
  });
});

describe("TextToolCallFilter", () => {
  it("shows ordinary text, including tags that aren't tool calls", () => {
    expect(stream(["Use a <table> or <b>bold</b>", " and 1 < 2."])).toEqual({
      shown: "Use a <table> or <b>bold</b> and 1 < 2.",
      held: "",
    });
  });

  it("holds a tool call split across chunks, and everything after it", () => {
    const { shown, held } = stream([
      "Checking.\n<to",
      "ol_ca",
      'll>{"name":"bash"',
      "}</tool_call>\nafter",
    ]);
    expect(shown).toBe("Checking.\n");
    expect(held).toBe('<tool_call>{"name":"bash"}</tool_call>\nafter');
  });

  it("holds function_calls and invoke openers", () => {
    expect(stream(["a<function_", "calls>x"]).held).toBe("<function_calls>x");
    expect(stream(["a<invoke", ' name="bash">'])).toEqual({
      shown: "a",
      held: '<invoke name="bash">',
    });
  });

  it("re-reads a held `<` that turned out to start something else", () => {
    expect(stream(["<<tool_call>x"])).toEqual({ shown: "<", held: "<tool_call>x" });
  });

  it("returns a partial opener left at the end", () => {
    expect(stream(["see <tool_"])).toEqual({ shown: "see ", held: "<tool_" });
  });

  it("never holds inside a code fence", () => {
    const text = '```\n<tool_call>{"name":"bash"}</tool_call>\n```\n';
    expect(stream([text.slice(0, 5), text.slice(5)])).toEqual({ shown: text, held: "" });
    expect(stream(["``", "`x``", "`<tool_call>"]).held).toBe("<tool_call>");
  });
});
