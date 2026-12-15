import {
  lazy,
  memo,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  createContext,
} from "react";
import ReactMarkdown, { defaultUrlTransform } from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";
import { openProjectPath, openUrl, readChatImage, sendPrompt } from "./agent";
import { toast } from "./toast";
import { ImageCard } from "./ImageCard";
import { beginImageRequest, openImage } from "./ImageViewer";
import { codeLanguage, codeNodeText } from "./markdown-prompt";
import { HTML_FENCE, visibleBlockCount } from "./collapse";
import { CodeBlock, fenceFilename } from "./CodeBlock";
import { rehypeCodeLines } from "./rehype-code-lines";
import { isMathBlock, markMath, markedMath, outsideMath } from "./chat-math";
import { MathFormula } from "./MathFormula";
import { MENTION_TAG, rehypeMentions } from "./rehype-mentions";
import { usePlaySkin, type PlaySkin } from "./play-skin";
import type { PlayCritter } from "./agent";
import { DotCritter } from "./DotCritter";
import { marked } from "marked";
import { rehypeAnimateWords } from "./rehype-animate-words";
import { rehypeArrows } from "./rehype-arrows";
import { contentKey, useRememberedToggle } from "./remembered-toggle";
import {
  isComparisonTable,
  rehypeTopTables,
  tableCsv,
  tableMarkdown,
  tableText,
  type HastNode,
} from "./table-copy";
import { useAnimatedHeight } from "./animated-height";
import { MermaidBlock } from "./MermaidBlock";
import { CodePreview, HtmlPreviewFrame } from "./CodePreview";
import { isChartFence } from "./chart-fence";
import { isFenceClosed } from "./mermaid-ascii";
import "highlight.js/styles/github-dark.css";
import { Icon } from "./Icon";

interface Props {
  children: string;
  /**
   * True while this text is actively streaming in: the trailing block wraps
   * its words in spans that fade in on mount. Off by default, and dropped
   * again once the stream settles, so finished prose carries no extra DOM.
   */
  animate?: boolean;
  /** Lets streaming content settle existing word effects on Activity return. */
  contentRef?: React.RefObject<HTMLDivElement | null>;
}

function isExternalHref(href: string): boolean {
  const scheme = href.match(/^([a-z][a-z0-9+.-]*):/i)?.[1].toLowerCase();
  return Boolean(scheme && scheme !== "file" && scheme.length > 1);
}

const IMAGE_FILE = /\.(png|jpe?g|gif|webp|bmp)(?::\d+){0,2}([?#].*)?$/i;

/**
 * Anchor that opens outside the webview. Browser links go to the OS browser;
 * file-ish links from the agent (`src/App.tsx`, `/abs/file.ts`, `file://…`) open
 * against the current project window's cwd.
 */
function ExternalLink({
  href,
  children,
}: {
  href?: string;
  children?: React.ReactNode;
}): React.ReactElement {
  return (
    <a
      href={href}
      onClick={(e) => {
        // No usable address: a link still streaming in (its placeholder is
        // blanked by react-markdown's URL filter), an unsafe one the filter
        // removed, or `[x]()`. Following an empty href would reload the app.
        if (!href) {
          e.preventDefault();
          return;
        }
        if (href.startsWith("#")) return;
        e.preventDefault();
        const current = beginImageRequest();
        if (isExternalHref(href)) {
          void openUrl(href);
        } else if (IMAGE_FILE.test(href)) {
          // A picture the agent points at opens in the app, like one shown inline.
          const link = e.currentTarget;
          void readChatImage(href).then((url) => {
            if (!current()) return;
            if (url) openImage(url, link);
            else void openProjectPath(href);
          });
        } else {
          void openProjectPath(href);
        }
      }}
    >
      {children}
    </a>
  );
}

function fileName(path: string): string {
  return (
    path
      .replace(/[?#].*$/, "")
      .split(/[\\/]/)
      .filter(Boolean)
      .pop() ?? path
  );
}

type LocalImage = { path: string; url: string | null };

/**
 * An image in a reply. The webview can't load disk paths (or, by CSP, web
 * images), so local files are read through the app and anything that still
 * can't be shown becomes a link to it instead of a broken "?" icon.
 * Spans throughout: markdown images sit inside a <p>.
 */
function MarkdownImage({ src, alt }: { src?: string; alt?: string }): React.ReactElement | null {
  const inline = src !== undefined && /^(data|blob):/i.test(src);
  const local = src && !inline && !isExternalHref(src) ? src : undefined;
  const [loaded, setLoaded] = useState<LocalImage | null>(null);
  const [broken, setBroken] = useState<string | null>(null);
  useEffect(() => {
    if (!local) return;
    let live = true;
    void readChatImage(local).then((url) => {
      if (live) setLoaded({ path: local, url });
    });
    return () => {
      live = false;
    };
  }, [local]);

  // Still streaming in, or a URL react-markdown's filter removed.
  if (!src) return alt ? <span className="md-img-alt">{alt}</span> : null;
  // Web images stay blocked (CSP: no tracking pixels from model output).
  const url = inline ? src : !local ? null : loaded?.path === local ? loaded.url : undefined;
  if (url === undefined) {
    return (
      <span className="md-img-loading" role="status">
        Loading image {fileName(src)}…
      </span>
    );
  }
  if (url === null || broken === url) {
    return (
      <span className="md-img-missing">
        Couldn't show image: <ExternalLink href={src}>{alt || fileName(src)}</ExternalLink>
      </span>
    );
  }
  return (
    <ImageCard
      inline
      className="md-img"
      src={url}
      alt={alt ?? ""}
      path={local}
      caption={local ? alt || fileName(local) : undefined}
      title={local}
      onError={() => setBroken(url)}
    />
  );
}

// Only local paths bypass the URL scheme filter; never turn an arbitrary scheme into a file.
function urlTransform(url: string, key: string, node: { tagName?: string }): string {
  const image = key === "src" && node.tagName === "img";
  if (image && /^data:image\/(png|jpeg|gif|webp|bmp);/i.test(url)) return url;
  if (image || (key === "href" && node.tagName === "a")) {
    if (/^file:\/\//i.test(url)) {
      const local = /^file:\/\/(?:localhost)?(\/(?![/\\]|%5c|%2f).*)$/i.exec(url);
      if (!local) return "";
      const path = local[1];
      return /^\/[a-z]:\//i.test(path) ? path.slice(1) : `file://${path}`;
    }
    // A drive letter or a filename with a line number looks like a protocol to Markdown.
    if (/^[a-z]:(?:\/|%5c)/i.test(url)) return url;
    if (/^[\w.-]+\.[\w-]+:\d+(?::\d+)?(?:[?#].*)?$/.test(url)) return `./${url}`;
  }
  return defaultUrlTransform(url);
}

/**
 * A markdown table inside its own sideways-scrolling frame. Cells wrap only
 * between words (see `.md-table-scroll` in App.css), so when the columns'
 * narrowest readable widths add up to more than the chat is wide, the frame
 * scrolls instead of squeezing columns down to a letter each. The table keeps
 * `display: table` (a block-display table loses its table semantics for
 * VoiceOver), and the frame is focusable so a keyboard can scroll it.
 */
/**
 * A numbered list. Replies show top-level steps as rows numbered by a CSS
 * counter; a list GG continues after a code block arrives as `start="4"`, so
 * the counter starts where the list does instead of restarting at 1.
 */
function StepList({
  start,
  children,
}: {
  start?: number;
  children?: React.ReactNode;
}): React.ReactElement {
  const first = typeof start === "number" && Number.isFinite(start) ? start : 1;
  return (
    <ol start={first === 1 ? undefined : first} style={{ counterReset: `step ${first - 1}` }}>
      {children}
    </ol>
  );
}

/**
 * A top-level table gets Markdown and CSV copy actions underneath. One
 * whose option cells are all ✓ or — is a comparison, coloured
 * by CSS and left without buttons. Tables inside lists or quotes stay plain.
 */
function ScrollTable({
  children,
  node,
  "data-top": top,
}: {
  children?: React.ReactNode;
  node?: HastNode;
  "data-top"?: string;
}): React.ReactElement {
  const text = useMemo(() => (node ? tableText(node) : null), [node]);
  const comparison = text !== null && isComparisonTable(text);
  const [copied, setCopied] = useState<"markdown" | "csv" | null>(null);
  const copy = useCallback(
    (format: "markdown" | "csv") => {
      if (!node) return;
      const value =
        format === "markdown" ? tableMarkdown(tableText(node, true)) : tableCsv(tableText(node));
      void navigator.clipboard
        .writeText(value)
        .then(() => {
          setCopied(format);
          setTimeout(() => setCopied(null), 1500);
        })
        .catch(() => toast("Couldn't copy to the clipboard.", "error"));
    },
    [node],
  );
  const frame = (
    <div
      className="md-table-scroll"
      tabIndex={0}
      role="region"
      aria-label={comparison ? "Comparison table" : "Table"}
      data-comparison={comparison ? "" : undefined}
    >
      <table>{children}</table>
    </div>
  );
  if (top === undefined || !node) return frame;
  const button = (format: "markdown" | "csv", label: string): React.ReactElement => {
    const title = copied === format ? "Copied" : `Copy ${label}`;
    return (
      <button
        type="button"
        className="code-btn"
        data-dust=""
        aria-label={title}
        title={title}
        onClick={() => copy(format)}
      >
        <Icon name={copied === format ? "check" : "copy"} />
        {label}
      </button>
    );
  };
  return (
    <div className="md-table" data-footnote="">
      {frame}
      {!comparison && (
        <div className="code-foot">
          <div className="code-actions">
            {button("markdown", "Markdown")}
            {button("csv", "CSV")}
          </div>
        </div>
      )}
    </div>
  );
}

/** Cells with at least this much text are sentences, not labels. */
const PROSE_CELL_CHARS = 24;

/**
 * A body cell. Sentence-length cells get a readable minimum width
 * (`.md-cell-prose`), so a wide table scrolls instead of squeezing them into a
 * word per line; short labels ("Low", "Done") keep their natural width. Only
 * `style` (GFM column alignment) is carried over from the parser.
 */
function TableCell({
  children,
  style,
}: {
  children?: React.ReactNode;
  style?: React.CSSProperties;
}): React.ReactElement {
  const text = codeNodeText(children);
  // ✓ and — are coloured only inside a comparison table (CSS).
  const mark = text === "✓" ? "md-yes" : text === "—" ? "md-no" : undefined;
  const prose = text.length >= PROSE_CELL_CHARS;
  return (
    <td className={prose ? "md-cell-prose" : mark} style={style}>
      {children}
    </td>
  );
}

/**
 * True once the surrounding Ken bubble has FINISHED streaming. While Ken is
 * still typing the prompt, this is false and the "Send to GG Coder" button is
 * withheld so the user can't fire a half-written prompt by accident. Defaults to
 * true so ordinary (non-streaming) renders — resumed history, GG Coder text —
 * always show the button. Provided by Markdown; consumed by PromptBlock.
 */
const PromptReadyContext = createContext(true);

/**
 * Handler the "Send to GG Coder" button calls when clicked. App provides one
 * that pushes a shimmering "Sent to GG Coder" user bubble into the transcript
 * (like a slash command renders) and then sends the prompt. Resolves false when
 * the prompt never reached the agent, so the button can offer it again. Defaults
 * to null, in which case the button falls back to sending directly with no
 * transcript row (safe for any render outside App). */
const PromptSendContext = createContext<((text: string) => Promise<boolean>) | null>(null);

/**
 * A Ken-recommended GG Coder prompt. Ken wraps every runnable prompt in a
 * ```prompt fence; we render the body in a styled block with a "Send to GG
 * Coder" button that fires it into the build session exactly as if the user
 * typed it. The button only appears once Ken's reply has finished streaming
 * (PromptReadyContext), and once sent it stays "Sent" so it's clear it landed.
 */
function PromptBlock({ body }: { body: string }): React.ReactElement {
  const ready = useContext(PromptReadyContext);
  const onSend = useContext(PromptSendContext);
  const [sent, setSent] = useState(false);
  const send = useCallback(() => {
    const text = body.replace(/\n$/, "").trim();
    if (!text) return;
    // Route through App so it can render the shimmering "Sent to GG Coder" user
    // bubble; fall back to a direct send if no handler is provided. Stays "Sent"
    // (disabled) afterward so the user can see it landed and can't double-fire.
    // A send that failed re-enables the button so the prompt isn't lost.
    setSent(true);
    const delivered = onSend
      ? onSend(text)
      : sendPrompt(text).then(
          () => true,
          () => {
            toast("Couldn't send the prompt to GG Coder. Try again.", "error");
            return false;
          },
        );
    void delivered.then((ok) => {
      if (!ok) setSent(false);
    });
  }, [body, onSend]);
  // A chat card, like a PR card: what it is, the prompt, then the action.
  return (
    <div className="chat-card ken-prompt" role="group" aria-label="Prompt for GG Coder">
      <div className="chat-card-head">
        <Icon name="enter" />
        <span>Prompt for GG Coder</span>
      </div>
      <div className="chat-card-text">{body.replace(/\n$/, "")}</div>
      {ready && (
        <div className="chat-card-foot">
          {sent ? (
            <span className="chat-card-state" role="status">
              <Icon name="check" /> <b>Sent to GG Coder</b>
            </span>
          ) : (
            <>
              <span className="chat-card-state">Ken's suggestion</span>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={send}
                title="Send this prompt to GG Coder"
              >
                Send to GG Coder
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Dispatch for ReactMarkdown's `pre` override. Hook-free so the branch is safe:
 * a ```prompt fence (Ken's runnable-prompt contract) renders as a PromptBlock
 * with a "Send to GG Coder" button; everything else is a normal CodeBlock.
 */
function PreBlock({
  children,
  node,
}: {
  children?: React.ReactNode;
  node?: HastNode;
}): React.ReactElement {
  const language = codeLanguage(children);
  if (language === "prompt") {
    return <PromptBlock body={codeNodeText(children)} />;
  }
  if (language === "mermaid") return <MermaidFence>{children}</MermaidFence>;
  if (language && /^html?$/i.test(language)) return <HtmlFence>{children}</HtmlFence>;
  if (isChartFence(language)) return <ChartFence language={language!}>{children}</ChartFence>;
  if (language === "math") return <MathFence>{children}</MathFence>;
  const meta = (node?.children?.[0] as { data?: { meta?: unknown } } | undefined)?.data?.meta;
  return <CodeBlock filename={fenceFilename(meta)}>{children}</CodeBlock>;
}

// Charts load the first time a reply has one, not at startup.
const ChartView = lazy(() => import("./ChartView"));

/** A finished ```math block is a formula; while it streams, it's code. */
function MathFence({ children }: { children?: React.ReactNode }): React.ReactElement {
  const { closed } = useContext(FenceStateContext);
  if (!closed) return <CodeBlock>{children}</CodeBlock>;
  const tex = codeNodeText(children).trim();
  return <MathFormula tex={tex} raw={`$$${tex}$$`} display block />;
}

const faceKey = (name: string): string => name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** The face of an agent in this Play thread by name, ignoring case and spacing. */
function playFace(skin: PlaySkin, name: string): { name: string; critter: PlayCritter } | null {
  const key = faceKey(name);
  if (faceKey(skin.agent.name) === key) return skin.agent;
  for (const [face, critter] of Object.entries(skin.faces)) {
    if (faceKey(face) === key) return { name: face, critter };
  }
  return null;
}

/**
 * `@name` in a reply. In Play, a captain or coder in the room shows as a chip
 * with its face (openbot's reference chip); anywhere else it stays text.
 */
function Mention({ name }: { name?: string }): React.ReactElement {
  const skin = usePlaySkin();
  const face = skin && name ? playFace(skin, name) : null;
  if (!face) return <>@{name}</>;
  return (
    <span className="md-mention" title={face.name}>
      <span className="sr-only">Agent </span>
      <span className="md-mention-face" aria-hidden="true">
        <DotCritter critter={face.critter} size={16} fill />
      </span>
      <span className="md-mention-name">{face.name}</span>
    </span>
  );
}

/** Inline code, or math marked before parsing (chat-math.ts). */
function CodeSpan({
  node: _node,
  ...props
}: React.ComponentProps<"code"> & { node?: unknown }): React.ReactElement {
  const math = markedMath(codeNodeText(props.children));
  if (math) return <MathFormula tex={math.tex} raw={math.raw} display={math.display} />;
  return <code {...props} />;
}

/**
 * A finished ```chart block (or ```bar, ```pie…) draws as a chart; its parser
 * and drawing load the first time a reply has one.
 */
function ChartFence({
  language,
  children,
}: {
  language: string;
  children?: React.ReactNode;
}): React.ReactElement {
  const { closed } = useContext(FenceStateContext);
  const code = <CodeBlock>{children}</CodeBlock>;
  if (!closed) return code;
  return (
    // A fence merely named like a type is most likely code: it waits as code.
    <Suspense fallback={language === "chart" ? <div className="chart-pending" /> : code}>
      <ChartView language={language} source={codeNodeText(children)}>
        {children}
      </ChartView>
    </Suspense>
  );
}

/** A finished ```html block previews (sandboxed); while it streams, it's code. */
function HtmlFence({ children }: { children?: React.ReactNode }): React.ReactElement {
  const { closed } = useContext(FenceStateContext);
  if (!closed) return <CodeBlock>{children}</CodeBlock>;
  const source = codeNodeText(children);
  return (
    <CodePreview
      kind="html"
      language="html"
      title="HTML preview"
      preview={(fill) => <HtmlPreviewFrame source={source} fill={fill} />}
    >
      {children}
    </CodePreview>
  );
}

/** Whether this block's fence has closed, and whether its reply is still streaming in. */
interface FenceState {
  closed: boolean;
  live: boolean;
}
const FENCE_STATES: Readonly<Record<string, FenceState>> = {
  "00": { closed: false, live: false },
  "01": { closed: false, live: true },
  "10": { closed: true, live: false },
  "11": { closed: true, live: true },
};
const FenceStateContext = createContext<FenceState>(FENCE_STATES["10"]!);
const MERMAID_FENCE = /^(`{3,}|~{3,})[ \t]*mermaid\b/i;

function MermaidFence({ children }: { children?: React.ReactNode }): React.ReactElement {
  const { closed, live } = useContext(FenceStateContext);
  return (
    <MermaidBlock
      source={codeNodeText(children)}
      closed={closed}
      live={live}
      fallback={<CodeBlock>{children}</CodeBlock>}
    />
  );
}

/**
 * Split markdown into top-level blocks (headings, paragraphs, code blocks,
 * lists, etc.) using marked's lexer. Each block becomes a separately memoized
 * component so that during streaming, only the last (active) block re-parses
 * — earlier completed blocks hit React.memo and skip re-rendering entirely.
 *
 * This is the technique used by Vercel Streamdown, Cline, and the Vercel AI
 * SDK cookbook. It reduces per-token cost from O(message_length) to O(block_length).
 */
function parseMarkdownIntoBlocks(markdown: string): string[] {
  try {
    const tokens = marked.lexer(markdown);
    return tokens.map((token) => token.raw);
  } catch {
    return [markdown];
  }
}

/**
 * Whether a marked block's raw text is a COMPLETE ```prompt fence (closing ```
 * present), as opposed to one still being streamed. marked auto-closes an open
 * fence into a code token at EOF, so a closed block's raw ends with ``` while a
 * still-streaming one ends with the body. This is what reveals Ken's "Send to GG
 * Coder" button the instant the prompt finishes, not when his whole reply ends.
 */
function isPromptBlockComplete(raw: string): boolean {
  const t = raw.trim();
  if (!/^`{3,}[ \t]*prompt\b/i.test(t)) return false;
  const firstNewline = t.indexOf("\n");
  if (firstNewline === -1) return false; // only the opening line so far
  const body = t.slice(firstNewline + 1).trimEnd();
  return /`{3,}\s*$/.test(body);
}

// Registration builds a language registry, but the transform only mutates its input tree and file.
let highlighter: ReturnType<typeof rehypeHighlight> | undefined;
const highlight = () => (highlighter ??= rehypeHighlight());

const ANIMATED_PLUGINS = [
  highlight,
  rehypeCodeLines,
  rehypeArrows,
  rehypeTopTables,
  rehypeMentions,
  rehypeAnimateWords,
];
/**
 * How long a block keeps its word spans after a newer block starts below it.
 * Covers the reveal catching up plus the word fade (`--dur-row`, 220ms), so the
 * last words of a finished paragraph finish fading instead of snapping solid.
 */
const WORD_FADE_HOLD_MS = 450;
const PLUGINS = [highlight, rehypeCodeLines, rehypeArrows, rehypeTopTables, rehypeMentions];
const COMPONENTS = {
  a: ExternalLink,
  code: CodeSpan,
  [MENTION_TAG]: Mention,
  img: MarkdownImage,
  ol: StepList,
  pre: PreBlock,
  table: ScrollTable,
  td: TableCell,
};

const REMARK_PLUGINS = [remarkGfm];
/** Blocks rendered once, by their text: a chat opened again skips the markdown pipeline. */
const BLOCK_CACHE_MAX = 1500;
const blockCache = new Map<string, React.ReactElement>();

/** Trims blank lines, marks math, and turns a model's literal `\\n` into newlines outside math. */
const normalizeBlock = (content: string): string =>
  outsideMath(markMath(content.replace(/^\n+|\n+$/g, "")), (text) =>
    text.replace(/\\n/g, "\n"),
  ).replace(/^\n+|\n+$/g, "");

/** A settled block's rendering, from the cache when it has been rendered before. */
function settledBlock(normalized: string): React.ReactElement {
  const hit = blockCache.get(normalized);
  if (hit) {
    blockCache.delete(normalized);
    blockCache.set(normalized, hit);
    return hit;
  }
  // react-markdown's sync renderer is a plain function (no hooks), so its
  // element tree can be kept and handed to React again on the next mount.
  const element = ReactMarkdown({
    children: normalized,
    remarkPlugins: REMARK_PLUGINS,
    rehypePlugins: PLUGINS,
    components: COMPONENTS,
    urlTransform,
  });
  blockCache.set(normalized, element);
  while (blockCache.size > BLOCK_CACHE_MAX) blockCache.delete(blockCache.keys().next().value!);
  return element;
}

/**
 * Render a reply's markdown ahead of time (a session about to open), a little
 * at a time between frames, so showing it later reuses the work. Stops early
 * when `cancelled` says so.
 */
export function warmMarkdown(
  texts: readonly string[],
  cancelled: () => boolean = () => false,
): void {
  let remaining = texts.length;
  let blocks: string[] = [];
  let at = 0;
  const step = (): void => {
    const until = performance.now() + 6;
    while (!cancelled()) {
      if (at === blocks.length && !remaining) return;
      if (performance.now() >= until) {
        setTimeout(step, 0);
        return;
      }
      if (at === blocks.length) {
        // The newest replies are mounted first. Lex only one reply before checking the budget again.
        blocks = parseMarkdownIntoBlocks(texts[--remaining]!);
        at = 0;
      } else {
        settledBlock(normalizeBlock(blocks[at++]!));
      }
    }
  };
  if (remaining) setTimeout(step, 0);
}

const MemoizedMarkdownBlock = memo(
  function MarkdownBlock({
    content,
    promptReady,
    fenceClosed,
    animate,
  }: {
    content: string;
    promptReady: boolean;
    fenceClosed: boolean;
    animate: boolean;
  }): React.ReactElement {
    const normalized = normalizeBlock(content);
    // Keep finished diagrams and previews mounted when the rest of the reply settles.
    const words =
      animate && !(fenceClosed && (MERMAID_FENCE.test(normalized) || HTML_FENCE.test(normalized)));
    return (
      <FenceStateContext.Provider value={FENCE_STATES[`${+fenceClosed}${+animate}`]!}>
        <PromptReadyContext.Provider value={promptReady}>
          {words ? (
            <ReactMarkdown
              remarkPlugins={REMARK_PLUGINS}
              rehypePlugins={ANIMATED_PLUGINS}
              components={COMPONENTS}
              urlTransform={urlTransform}
            >
              {normalized}
            </ReactMarkdown>
          ) : (
            settledBlock(normalized)
          )}
        </PromptReadyContext.Provider>
      </FenceStateContext.Provider>
    );
  },
  (prev, next) =>
    prev.content === next.content &&
    prev.promptReady === next.promptReady &&
    prev.fenceClosed === next.fenceClosed &&
    prev.animate === next.animate,
);

/**
 * Renders assistant text as GitHub-flavored markdown with syntax-highlighted
 * fenced code blocks. Mirrors the TUI's Markdown.tsx role in the web build.
 *
 * Splits the text into top-level blocks via marked.lexer() and memoizes each
 * block individually. During streaming, when text_delta grows the last
 * paragraph, only that paragraph re-parses — all earlier blocks (finished
 * code blocks, completed paragraphs) hit memo() and bail out.
 */
export const Markdown = memo(function Markdown({
  children,
  animate = false,
  contentRef,
}: Props): React.ReactElement {
  const blocks = useMemo(() => parseMarkdownIntoBlocks(children), [children]);
  // Oversized content mounts only its leading blocks. Fenced-code folding above
  // handles one huge block; this handles the other shape, hundreds of ordinary
  // blocks in a single row, which no per-block rule would catch.
  const visibleCount = useMemo(() => visibleBlockCount(blocks), [blocks]);
  const [rowExpanded, setRowExpanded] = useRememberedToggle(
    visibleCount < blocks.length ? contentKey("markdown", children) : null,
    false,
  );
  const ownRootRef = useRef<HTMLDivElement>(null);
  const rootRef = contentRef ?? ownRootRef;
  const captureHeight = useAnimatedHeight(rootRef, rowExpanded, rowExpanded ? children : undefined);
  // Keep previews even after a folded dump, keyed by their original position.
  const visible = useMemo(() => {
    const indices: number[] = [];
    for (let i = 0; i < blocks.length; i++) {
      if (rowExpanded || i < visibleCount || HTML_FENCE.test(blocks[i])) indices.push(i);
    }
    return indices;
  }, [blocks, rowExpanded, visibleCount]);
  const lastIndex = visible[visible.length - 1] ?? -1;
  // Blocks from `spanFrom` on carry word spans while the row animates. A block
  // that stops being the last one keeps them for WORD_FADE_HOLD_MS, so its
  // final words finish fading; dropping them at once cut those fades short and
  // the words snapped solid at the end of every paragraph. Blocks already on
  // screen at mount (history) never get spans.
  const [spanFrom, setSpanFrom] = useState(() => Math.max(0, lastIndex));
  const holdTimers = useRef(new Set<number>());
  useEffect(() => {
    if (!animate || lastIndex <= spanFrom) return;
    const timer = window.setTimeout(() => {
      holdTimers.current.delete(timer);
      setSpanFrom((prev) => Math.max(prev, lastIndex));
    }, WORD_FADE_HOLD_MS);
    holdTimers.current.add(timer);
    // Not cleared on the next block: each finished block gets its full hold.
  }, [animate, lastIndex, spanFrom]);
  useEffect(() => {
    const timers = holdTimers.current;
    return () => {
      for (const timer of timers) clearTimeout(timer);
    };
  }, []);
  return (
    <div ref={rootRef} className="markdown">
      {visible.map((index) => (
        // A ```prompt block reveals its "Send to GG Coder" button as soon as ITS
        // own closing fence arrives (per-block), not when the whole reply ends —
        // so the button shows right after Ken finishes the prompt even if he
        // keeps talking after it.
        <MemoizedMarkdownBlock
          key={index}
          content={blocks[index]}
          promptReady={isPromptBlockComplete(blocks[index])}
          fenceClosed={isFenceClosed(blocks[index]) || isMathBlock(blocks[index])}
          // Only the trailing block is still growing; the ones just above it
          // keep their spans briefly so their last words finish fading. Older
          // blocks stay memoized and span-free.
          animate={animate && index >= spanFrom}
        />
      ))}
      {visible.length < blocks.length && (
        <button
          type="button"
          className="code-expand"
          data-dust=""
          onClick={() => {
            captureHeight();
            setRowExpanded(true);
          }}
        >
          {`Show full output (${blocks.length - visible.length} more blocks)`}
        </button>
      )}
    </div>
  );
});

/** Provider for the "Send to GG Coder" click handler. App wraps the transcript
 *  with this so prompt-block buttons push a transcript row + send. */
export const PromptSendProvider = PromptSendContext.Provider;
