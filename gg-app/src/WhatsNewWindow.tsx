import { useEffect } from "react";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { CaretRightIcon, SparkleIcon, XIcon } from "@phosphor-icons/react";
import { theme } from "./theme";
import { recentChangelog, type ChangelogEntry } from "./changelog";
import { Confetti } from "./Confetti";
import { ShimmerText } from "./ShimmerText";
import { Badge } from "./Badge";

/**
 * Body of the dedicated, screen-centered "What's new" window (the borderless
 * Tauri window built by Rust `open_whatsnew_window`, reached via the
 * `?whatsnew=1` flag in main.tsx). Renders the most recent changelog bullets
 * (capped at 50, see `recentChangelog`) inside a scroll container that only
 * engages on overflow. The latest release is featured in full; older ones fold
 * into expandable rows. Closing — Escape, the × button, or "Got it" — closes
 * the whole window.
 */
const HIGHLIGHT_TERMS = [
  "MiMo-V2.5-Pro-UltraSpeed",
  "GPT-6 Astra",
  "GPT-6.1 Sol",
  "GPT-6 Sol",
  "GPT-6 Luna",
  "GPT-5.6 Ultra",
  "GPT-5.6",
  "GPT-5.5",
  "GPT-5.4 Mini",
  "GPT-5.4",
  "GPT-5.3 Codex",
  "Gemini 3.5 Flash",
  "Gemini 3.1 Pro",
  "Claude Sonnet 5",
  "Claude Fable 5.2",
  "Claude Fable 5",
  "Sakana Fugu",
  "Fugu Ultra",
  "Radio Paradise",
  "Steroids",
  "Prompt Enhancer",
  "Send to GG Coder",
  "Grant Permissions",
  "Autopilot",
  "Scorecard",
  "Enhance",
  "@Ken",
  "Radio",
  "Windows",
  "Notes",
  "MCP",
] as const;

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const highlightPattern = new RegExp(
  `\`([^\`]+)\`|(${HIGHLIGHT_TERMS.map(escapeRegex).join("|")})|\\b(\\d+(?:\\.\\d+)?(?:K|M| MB| tokens?| minutes?| hour| updates?))\\b`,
  "g",
);

export function releaseText(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  let cursor = 0;
  for (const match of text.matchAll(highlightPattern)) {
    const index = match.index ?? 0;
    if (index > cursor) nodes.push(text.slice(cursor, index));
    const value = match[1] ?? match[2] ?? match[3] ?? match[0];
    nodes.push(
      <strong className="whatsnew-highlight" key={`${index}-${value}`}>
        {value}
      </strong>,
    );
    cursor = index + match[0].length;
  }
  if (cursor < text.length) nodes.push(text.slice(cursor));
  return nodes;
}

// Abbreviations whose period never ends a sentence.
const ABBREVIATION = /\b(?:e\.g|i\.e|vs|etc)$/i;

/** Splits a release bullet into its first sentence (the headline) and the rest,
 *  never breaking inside a backtick span or after an abbreviation. */
export function splitHeadline(text: string): [string, string] {
  let ticks = 0;
  for (let i = 0; i < text.length - 1; i++) {
    const ch = text[i];
    if (ch === "`") {
      ticks++;
      continue;
    }
    if (
      (ch === "." || ch === "!" || ch === "?") &&
      text[i + 1] === " " &&
      ticks % 2 === 0 &&
      !ABBREVIATION.test(text.slice(0, i))
    ) {
      const rest = text.slice(i + 2).trim();
      if (rest) return [text.slice(0, i + 1), rest];
    }
  }
  return [text, ""];
}

export function formatReleaseDate(date: string): string {
  const parsed = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return date;
  return parsed.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

function closeSelf(): void {
  void getCurrentWebviewWindow()
    .close()
    .catch(() => {});
}

function ReleaseItems({ items }: { items: string[] }): React.ReactElement {
  return (
    <ul className="whatsnew-list">
      {items.map((item, i) => {
        const [headline, body] = splitHeadline(item);
        return (
          <li key={i} className="whatsnew-item">
            <span className="whatsnew-item-headline">{releaseText(headline)}</span>
            {body && <span className="whatsnew-item-body">{releaseText(body)}</span>}
          </li>
        );
      })}
    </ul>
  );
}

function PastRelease({ section }: { section: ChangelogEntry }): React.ReactElement {
  const count = section.items.length;
  return (
    <details className="whatsnew-past">
      <summary className="whatsnew-past-summary">
        <CaretRightIcon
          className="whatsnew-past-caret"
          size={12}
          weight="bold"
          aria-hidden="true"
        />
        <span className="whatsnew-past-version">{`v${section.version}`}</span>
        <span className="whatsnew-past-date">{formatReleaseDate(section.date)}</span>
        <span className="whatsnew-past-count">{`${count} ${count === 1 ? "change" : "changes"}`}</span>
      </summary>
      <div className="whatsnew-past-body">
        <ReleaseItems items={section.items} />
      </div>
    </details>
  );
}

export function WhatsNewWindow(): React.ReactElement {
  // Escape closes the window (the borderless window has no native chrome).
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") closeSelf();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const [latest, ...history] = recentChangelog(50);

  return (
    <div className="whatsnew-window" style={{ background: theme.surface2 }}>
      <Confetti />
      <div className="modal-head whatsnew-head">
        <div className="whatsnew-head-text">
          <span className="whatsnew-eyebrow">
            <SparkleIcon size={12} weight="fill" aria-hidden="true" />
            Just updated
          </span>
          <h1 className="modal-title whatsnew-title">
            <ShimmerText base={theme.primary} bright={theme.secondary}>
              What&apos;s new in Kleio
            </ShimmerText>
          </h1>
          {latest && (
            <span className="whatsnew-meta">
              {`Version ${latest.version} · ${formatReleaseDate(latest.date)}`}
            </span>
          )}
        </div>
        <button
          className="modal-close"
          type="button"
          aria-label="Close"
          title="Close"
          onClick={closeSelf}
        >
          <XIcon size={14} weight="bold" aria-hidden="true" />
        </button>
      </div>
      <div className="whatsnew-scroll">
        {latest && (
          <section className="whatsnew-section latest" aria-label={`Version ${latest.version}`}>
            <div className="whatsnew-version">
              <span>{`v${latest.version}`}</span>
              <Badge>Latest</Badge>
            </div>
            <ReleaseItems items={latest.items} />
          </section>
        )}
        {history.length > 0 && (
          <section className="whatsnew-history" aria-label="Previous updates">
            <div className="whatsnew-history-divider">
              <span>Previous updates</span>
            </div>
            {history.map((section) => (
              <PastRelease key={section.version} section={section} />
            ))}
          </section>
        )}
      </div>
      <div className="modal-actions whatsnew-actions">
        <button className="modal-btn primary" type="button" onClick={closeSelf}>
          Got it
        </button>
      </div>
    </div>
  );
}
