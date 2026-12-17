import { useEffect, useState } from "react";
import type { default as Katex } from "katex";
import { CodeBlock } from "./CodeBlock";
import { useTrustedMarkup } from "./useTrustedMarkup";

type Engine = typeof Katex;

let engine: Engine | null = null;
let loading: Promise<Engine> | null = null;

/** KaTeX and its stylesheet load on the first formula, in their own chunk. */
function loadKatex(): Promise<Engine> {
  loading ??= Promise.all([import("katex"), import("katex/dist/katex.min.css")]).then(
    ([module]) => {
      engine = module.default;
      return engine;
    },
    (error: unknown) => {
      loading = null;
      throw error;
    },
  );
  return loading;
}

const CACHE_MAX = 500;
const cache = new Map<string, string | null>();

/** KaTeX's HTML for a formula, or null when it isn't valid TeX. */
function render(katex: Engine, tex: string, display: boolean): string | null {
  const key = `${display ? "d" : "i"}${tex}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  let html: string | null;
  try {
    // trust: false keeps \href, \url and \includegraphics out of model output.
    html = katex.renderToString(tex, {
      displayMode: display,
      throwOnError: true,
      trust: false,
      strict: "ignore",
    });
  } catch {
    html = null;
  }
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value!);
  cache.set(key, html);
  return html;
}

function texCode(tex: string): React.ReactElement {
  return (
    <code className="language-latex">
      {tex.split("\n").map((line, i) => (
        <span key={i} className="code-line">
          {`${line}\n`}
        </span>
      ))}
    </code>
  );
}

/**
 * A formula. Inline math sits in the line; display math (`$$`, `\[`) is its own
 * line; a ```math block is a block. TeX KaTeX can't read shows as code instead.
 */
export function MathFormula({
  tex,
  raw,
  display,
  block = false,
}: {
  readonly tex: string;
  /** As written, with its delimiters: shown while KaTeX loads, and if it fails. */
  readonly raw: string;
  readonly display: boolean;
  readonly block?: boolean;
}): React.ReactElement {
  const [katex, setKatex] = useState<Engine | null>(engine);
  useEffect(() => {
    if (katex) return;
    let live = true;
    loadKatex().then(
      (loaded) => {
        if (live) setKatex(() => loaded);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [katex]);
  const html = katex && render(katex, tex, display);
  const markup = useTrustedMarkup(html ?? "");
  if (!katex) {
    return block ? (
      <CodeBlock>{texCode(tex)}</CodeBlock>
    ) : (
      <span className="math-pending">{raw}</span>
    );
  }
  if (html === null) {
    return block ? <CodeBlock>{texCode(tex)}</CodeBlock> : <code>{raw}</code>;
  }
  return block ? (
    <div className="math-display math-block" {...markup} />
  ) : (
    <span className={display ? "math-display" : "math"} {...markup} />
  );
}
