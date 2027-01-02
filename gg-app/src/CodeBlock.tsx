import { Children, cloneElement, isValidElement, useCallback, useRef, useState } from "react";
import { contentKey, useRememberedToggle } from "./remembered-toggle";
import { useAnimatedHeight } from "./animated-height";
import { CODE_MOUNT_LINES } from "./collapse";
import { codeLanguage, codeNodeText } from "./markdown-prompt";
import { Icon } from "./Icon";
import { toast } from "./toast";

const LANGUAGE_NAMES: Readonly<Record<string, string>> = {
  bash: "Shell",
  sh: "Shell",
  shell: "Shell",
  zsh: "Shell",
  console: "Shell",
  c: "C",
  cpp: "C++",
  cs: "C#",
  csharp: "C#",
  css: "CSS",
  csv: "CSV",
  diff: "Diff",
  patch: "Diff",
  dockerfile: "Dockerfile",
  go: "Go",
  chart: "Chart",
  html: "HTML",
  htm: "HTML",
  java: "Java",
  js: "JavaScript",
  javascript: "JavaScript",
  jsx: "JSX",
  json: "JSON",
  kotlin: "Kotlin",
  latex: "LaTeX",
  tex: "LaTeX",
  lua: "Lua",
  md: "Markdown",
  markdown: "Markdown",
  mermaid: "Mermaid",
  php: "PHP",
  py: "Python",
  python: "Python",
  rb: "Ruby",
  ruby: "Ruby",
  rs: "Rust",
  rust: "Rust",
  scss: "SCSS",
  sql: "SQL",
  swift: "Swift",
  toml: "TOML",
  ts: "TypeScript",
  typescript: "TypeScript",
  tsx: "TSX",
  xml: "XML",
  yaml: "YAML",
  yml: "YAML",
};

/** The header's language tag: a known name, else the fence's own word, else Text. */
export function languageLabel(language: string | null): string {
  if (!language) return "Text";
  return LANGUAGE_NAMES[language.toLowerCase()] ?? language;
}

/** The filename after a fence's language (```ts src/a.ts), if any. */
export function fenceFilename(meta: unknown): string | undefined {
  if (typeof meta !== "string") return undefined;
  const name = meta
    .trim()
    .replace(/^(?:title|file(?:name)?)=/i, "")
    .replace(/^(["'])(.*)\1$/, "$2");
  return name || undefined;
}

/**
 * Select the word under a point, bypassing the host webview's selection
 * granularity. macOS WKWebView (what Tauri renders in) double-clicks a
 * preformatted block by *paragraph*, selecting the entire code block instead
 * of one word. We override that: resolve the caret at the click, expand to the
 * surrounding word, and set the selection ourselves. Returns false if we can't
 * resolve a caret (then the native behavior stands).
 */
function selectWordAtPoint(x: number, y: number): boolean {
  const doc = document as Document & {
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
  };
  let node: Node | null = null;
  let offset = 0;
  if (doc.caretRangeFromPoint) {
    const r = doc.caretRangeFromPoint(x, y);
    if (r) {
      node = r.startContainer;
      offset = r.startOffset;
    }
  } else if (doc.caretPositionFromPoint) {
    const p = doc.caretPositionFromPoint(x, y);
    if (p) {
      node = p.offsetNode;
      offset = p.offset;
    }
  }
  if (!node || node.nodeType !== Node.TEXT_NODE) return false;
  const text = node.textContent ?? "";
  if (!text) return false;
  // A "word" for code is a run of identifier characters; if the caret sits on a
  // non-word, non-space character, select the run of such symbols instead.
  const isWord = (c: string): boolean => /[A-Za-z0-9_$]/.test(c);
  const isSpace = (c: string): boolean => /\s/.test(c);
  let start = Math.min(offset, text.length);
  const cls = (c: string): 0 | 1 | 2 => (isSpace(c) ? 0 : isWord(c) ? 1 : 2);
  // Anchor on the character to the right of the caret, else the one to the left.
  const here = start < text.length ? text[start] : (text[start - 1] ?? "");
  const kind = cls(here);
  if (kind === 0) return false; // whitespace — let the default (collapse) stand
  if (start >= text.length) start = text.length - 1;
  let end = start;
  while (start > 0 && cls(text[start - 1]) === kind) start--;
  while (end < text.length && cls(text[end]) === kind) end++;
  const range = document.createRange();
  range.setStart(node, start);
  range.setEnd(node, end);
  const sel = window.getSelection();
  if (!sel) return false;
  sel.removeAllRanges();
  sel.addRange(range);
  return true;
}

/**
 * A fenced code block, as openbot's: a header with the filename, language,
 * Wrap and Copy, then numbered lines that scroll inside 420px. A dump past
 * CODE_MOUNT_LINES mounts only its head until "Show all" (the memory win).
 * Preview cards share the controls, above the code or below the artwork.
 */
export function CodeBlock({
  children,
  filename,
  actions,
  trailing,
  body,
  canWrap = true,
  footnote = false,
  className,
  label,
}: {
  /** The highlighted `<code>` element, one `.code-line` span per line. */
  children?: React.ReactNode;
  filename?: string;
  /** Before Wrap and Copy (a preview's Preview/Code tabs). */
  actions?: React.ReactNode;
  /** After Copy (a preview's Expand). */
  trailing?: React.ReactNode;
  /** Replaces the code area; gets the code area to place. */
  body?: (code: React.ReactNode) => React.ReactNode;
  canWrap?: boolean;
  footnote?: boolean;
  className?: string;
  /** The header tag, when it isn't the fence's language. */
  label?: string;
}): React.ReactElement {
  const blockRef = useRef<HTMLElement>(null);
  const [copied, setCopied] = useState(false);
  const [wrapped, setWrapped] = useState(true);
  const language = codeLanguage(children);
  const tag = label ?? languageLabel(language);
  const text = codeNodeText(children);
  // Only the code element's line spans count; anything else renders whole.
  const lines = isValidElement(children)
    ? Children.toArray((children.props as { children?: React.ReactNode }).children)
    : [];
  const [showAll, setShowAll] = useRememberedToggle(
    lines.length > CODE_MOUNT_LINES ? contentKey("code", text) : null,
    false,
  );
  const cut = !showAll && lines.length > CODE_MOUNT_LINES;
  const captureHeight = useAnimatedHeight(
    cut || showAll ? blockRef : null,
    showAll,
    showAll ? text : undefined,
  );
  const shown =
    cut && isValidElement(children)
      ? cloneElement(children, undefined, lines.slice(0, CODE_MOUNT_LINES))
      : children;

  const copy = useCallback(() => {
    if (!text) return;
    void navigator.clipboard
      .writeText(text.replace(/\n$/, ""))
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      })
      .catch(() => toast("Couldn't copy to the clipboard.", "error"));
  }, [text]);

  const code = (
    <>
      <div className="code-scroll">
        <pre
          onDoubleClick={(e) => {
            if (selectWordAtPoint(e.clientX, e.clientY)) e.preventDefault();
          }}
        >
          {shown}
        </pre>
      </div>
      {cut && (
        <button
          type="button"
          className="code-expand"
          data-dust=""
          onClick={() => {
            captureHeight();
            setShowAll(true);
          }}
        >
          {`Show all ${lines.length} lines`}
        </button>
      )}
    </>
  );

  const copyLabel = copied ? "Copied" : "Copy code";
  const controls = (
    <div className={footnote ? "code-foot" : "code-head"}>
      {footnote ? (
        actions
      ) : (
        <div className="code-heading">
          {filename && (
            <span className="code-file" title={filename}>
              {filename}
            </span>
          )}
          <span className="code-lang">{tag}</span>
        </div>
      )}
      <div className="code-actions">
        {!footnote && actions}
        {canWrap && (
          <button
            type="button"
            className="code-btn"
            data-dust=""
            aria-label="Wrap lines"
            title="Wrap lines"
            aria-pressed={wrapped}
            onClick={() => setWrapped(!wrapped)}
          >
            <Icon name="enter" />
          </button>
        )}
        <button
          type="button"
          className="code-btn"
          data-dust=""
          aria-label={copyLabel}
          title={footnote ? copyLabel : undefined}
          onClick={copy}
        >
          <Icon name={copied ? "check" : "copy"} />
          {!footnote && (copied ? "Copied" : "Copy")}
        </button>
        {trailing}
      </div>
    </div>
  );

  return (
    <section
      ref={blockRef}
      className={className ? `code-block ${className}` : "code-block"}
      data-wrap={wrapped ? "" : undefined}
      data-footnote={footnote ? "" : undefined}
      aria-label={filename ? `${filename}, ${tag}` : `${tag} code`}
    >
      {!footnote && controls}
      {body ? body(code) : code}
      {footnote && controls}
    </section>
  );
}
