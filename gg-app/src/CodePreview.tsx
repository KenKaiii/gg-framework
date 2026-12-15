import { useCallback, useEffect, useRef, useState } from "react";
import { openUrl } from "./agent";
import { CodeBlock, languageLabel } from "./CodeBlock";
import { Modal } from "./Modal";
import { Icon } from "./Icon";

/**
 * What an HTML preview may load: nothing but inline styles and data: media.
 * No scripts run (the frame's sandbox has no allow-scripts) and nothing is fetched.
 */
export const HTML_PREVIEW_POLICY = [
  "default-src 'none'",
  "style-src 'unsafe-inline'",
  "img-src data:",
  "font-src data:",
  "media-src data:",
  "form-action 'none'",
  "base-uri 'none'",
].join("; ");

/** The frame's whole document: the policy first, then the reply's HTML. */
export function htmlPreviewDocument(html: string): string {
  return [
    "<!doctype html>",
    '<html><head><meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${HTML_PREVIEW_POLICY}">`,
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    // ui-design: keep default-font — a neutral page for the reply's own HTML, as openbot's preview
    "<style>html{color-scheme:light;color:CanvasText}body{margin:0;padding:12px;font-family:system-ui,sans-serif}</style>",
    "</head><body>",
    html,
    "</body></html>",
  ].join("");
}

/**
 * Tauri adds a nonce to the app's style-src, which voids 'unsafe-inline', and a srcdoc
 * frame inherits that policy: the page's <style> and style="" never apply. CSP doesn't
 * govern CSSOM writes, so the parent applies them that way instead.
 */
export function applyPageStyles(page: Document): void {
  const view = page.defaultView as (Window & typeof globalThis) | null;
  if (!view || !("adoptedStyleSheets" in page)) return;
  const sheets: CSSStyleSheet[] = [];
  for (const style of page.querySelectorAll("style")) {
    const sheet = new view.CSSStyleSheet({ media: style.media });
    sheet.replaceSync(style.textContent ?? "");
    sheets.push(sheet);
    // Where the policy let it apply (dev), the adopted copy replaces it.
    style.remove();
  }
  page.adoptedStyleSheets = [...page.adoptedStyleSheets, ...sheets];
  for (const el of page.querySelectorAll<HTMLElement>("[style]")) {
    el.style.cssText = el.getAttribute("style") ?? "";
  }
}

/** Links a preview may open: web and mail only, in the OS browser. */
const OPENABLE_LINK = /^(https?:|mailto:)/i;

// Last measured height per page, so a chat opened again paints its frames at
// their real height instead of 160px and then growing (pushing the reply down).
const measuredHeights = new Map<string, number>();
const MEASURED_KEEP = 64;

function rememberHeight(source: string, height: number): void {
  measuredHeights.delete(source);
  measuredHeights.set(source, height);
  if (measuredHeights.size > MEASURED_KEEP) {
    measuredHeights.delete(measuredHeights.keys().next().value!);
  }
}

export function HtmlPreviewFrame({
  source,
  fill = false,
}: {
  readonly source: string;
  readonly fill?: boolean;
}): React.ReactElement {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const loadedSource = useRef<string | null>(null);
  const [height, setHeight] = useState(() => measuredHeights.get(source));
  const measure = useCallback(() => {
    const page = frameRef.current?.contentDocument;
    // Before this page loads the frame holds a blank document; keep the remembered height.
    if (fill || !page || loadedSource.current !== source) return;
    const root = page.documentElement;
    // WebKit's initial scrollbar can shrink a responsive drawing enough to keep itself visible.
    let bounds = root.getBoundingClientRect();
    if (bounds.width > 0 && bounds.width < (page.defaultView?.innerWidth ?? 0)) {
      const overflow = root.style.overflowY;
      root.style.overflowY = "hidden";
      bounds = root.getBoundingClientRect();
      root.style.overflowY = overflow;
    }
    const next = Math.ceil(bounds.height);
    if (next === 0) return;
    rememberHeight(source, next);
    setHeight(next);
  }, [fill, source]);
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame || typeof ResizeObserver === "undefined") return;
    // Width changes reflow the page, so its height is measured again.
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    return () => observer.disconnect();
  }, [measure]);
  const onLoad = useCallback(() => {
    loadedSource.current = source;
    const page = frameRef.current?.contentDocument;
    if (page) applyPageStyles(page);
    measure();
    // Following a link would navigate the frame itself: open it outside instead.
    page?.addEventListener("click", (event) => {
      const link = (event.target as Element | null)?.closest?.("a[href], area[href]");
      if (!link) return;
      event.preventDefault();
      const href = link.getAttribute("href") ?? "";
      if (href.startsWith("#")) {
        page.getElementById(decodeURIComponent(href.slice(1)))?.scrollIntoView();
      } else if (OPENABLE_LINK.test(href)) {
        void openUrl(href);
      }
    });
  }, [measure, source]);
  return (
    <iframe
      ref={frameRef}
      className="code-preview-frame"
      title="HTML preview"
      sandbox="allow-same-origin"
      referrerPolicy="no-referrer"
      srcDoc={htmlPreviewDocument(source)}
      style={
        fill || height === undefined
          ? undefined
          : ({ "--code-preview-height": `${height}px` } as React.CSSProperties)
      }
      onLoad={onLoad}
    />
  );
}

export type CodePreviewKind = "html" | "chart";

export function PreviewTabs({
  showSource,
  onChange,
  previewLabel = "Preview",
  sourceLabel = "Code",
}: {
  showSource: boolean;
  onChange: (source: boolean) => void;
  previewLabel?: string;
  sourceLabel?: string;
}): React.ReactElement {
  return (
    <div className="code-seg" role="tablist" aria-label="Show">
      {[previewLabel, sourceLabel].map((label, index) => {
        const source = index === 1;
        const selected = source === showSource;
        return (
          <button
            key={label}
            type="button"
            role="tab"
            tabIndex={selected ? 0 : -1}
            aria-selected={selected}
            onClick={() => !selected && onChange(source)}
            onKeyDown={(event) => {
              if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
              event.preventDefault();
              const tabs = event.currentTarget.parentElement?.querySelectorAll("button");
              tabs?.[1 - index]?.focus();
              onChange(!source);
            }}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}

export function CodePreview({
  kind,
  language,
  title,
  preview,
  children,
}: {
  readonly kind: CodePreviewKind;
  /** The language names the region even when the tag is hidden. */
  readonly language: string;
  /** The expanded view's title. */
  readonly title: string;
  /** The drawn view; `fill` is true inside the expanded dialog. */
  readonly preview: (fill: boolean) => React.ReactNode;
  /** The fence's highlighted `<code>` element, for the Code tab and Copy. */
  readonly children?: React.ReactNode;
}): React.ReactElement {
  const [showSource, setShowSource] = useState(false);
  const [expanded, setExpanded] = useState(false);
  return (
    <>
      <CodeBlock
        className="code-preview"
        label={languageLabel(language)}
        canWrap={showSource}
        footnote
        actions={<PreviewTabs showSource={showSource} onChange={setShowSource} />}
        trailing={
          <button
            type="button"
            className="code-btn"
            data-dust=""
            aria-label="Expand preview"
            title="Expand"
            onClick={() => setExpanded(true)}
          >
            <Icon name="window" />
          </button>
        }
        body={(code) =>
          !showSource ? (
            <div className="code-preview-body" data-kind={kind}>
              {preview(false)}
            </div>
          ) : (
            code
          )
        }
      >
        {children}
      </CodeBlock>
      {expanded && (
        <Modal title={title} className="code-preview-modal" onClose={() => setExpanded(false)}>
          <div className="code-preview-body fill" data-kind={kind}>
            {preview(true)}
          </div>
        </Modal>
      )}
    </>
  );
}
