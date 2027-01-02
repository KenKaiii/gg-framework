// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { marked } from "marked";
import rehypeHighlight from "rehype-highlight";
import { afterEach, expect, it, vi } from "vitest";
import { Markdown, warmMarkdown } from "./Markdown";
import { CODE_MOUNT_LINES } from "./collapse";

vi.mock("./agent", () => ({ openProjectPath: vi.fn(), openUrl: vi.fn(), sendPrompt: vi.fn() }));
vi.mock("rehype-highlight", async (original) => {
  const { default: create } = await original<{ default: typeof rehypeHighlight }>();
  return { default: vi.fn(create) };
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it("registers languages once on demand across settled, animated and folded blocks", () => {
  expect(rehypeHighlight).not.toHaveBeenCalled();
  const samples = [
    ["ts", "const x = 1;", "const"],
    ["unknown-language", "unparsed <text>", undefined],
    ["py", "def f():", "def"],
    ["js", "let value = 3;", "let"],
  ] as const;
  for (const [lang, text, keyword] of samples) {
    const { container, unmount } = render(
      <Markdown animate={lang === "py"}>{`\`\`\`${lang}\n${text}\n\`\`\``}</Markdown>,
    );
    expect(container.querySelector(".code-line")?.textContent).toBe(`${text}\n`);
    expect(container.querySelector(".hljs-keyword")?.textContent).toBe(keyword);
    unmount();
  }
  const dump = Array.from({ length: 1000 }, (_, i) => `const line${i} = ${i};`).join("\n");
  const { container } = render(<Markdown>{`\`\`\`ts\n${dump}\n\`\`\``}</Markdown>);
  expect(container.querySelectorAll(".code-line .hljs-keyword")).toHaveLength(CODE_MOUNT_LINES);
  expect(rehypeHighlight).toHaveBeenCalledTimes(1);
});

it("yields after a costly lex and stops before parsing a superseded preview", () => {
  vi.useFakeTimers();
  const lexer = vi.spyOn(marked, "lexer");
  let cancelled = false;
  warmMarkdown(["old", "latest"], () => cancelled);
  expect(lexer).not.toHaveBeenCalled();
  vi.spyOn(performance, "now").mockReturnValueOnce(0).mockReturnValueOnce(0).mockReturnValue(7);
  vi.advanceTimersToNextTimer();
  expect(lexer.mock.calls.map(([text]) => text)).toEqual(["latest"]);
  cancelled = true;
  vi.runAllTimers();
  expect(lexer).toHaveBeenCalledTimes(1);
});

it("does not measure disclosure heights for a short reply or a short fence", () => {
  const style = vi.spyOn(window, "getComputedStyle");
  const { container } = render(<Markdown>{"Reply\n\n```ts\nconst n = 1;\n```"}</Markdown>);
  expect(container.querySelector(".hljs-keyword")?.textContent).toBe("const");
  expect(style.mock.calls.filter(([el]) => el.matches(".markdown,.code-block"))).toHaveLength(0);
});
