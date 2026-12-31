import { memo, useMemo, useState, type ReactNode } from "react";
import { FileIcon } from "./FileIcon";
import { Icon } from "./Icon";
import { Skeleton } from "./Skeleton";
import { highlightLines } from "./rehype-code-lines";
import "highlight.js/styles/github-dark.css";

interface Line {
  kind: "add" | "del" | "context" | "hunk" | "meta";
  text: string;
  before?: number;
  after?: number;
  code?: ReactNode;
}
type Tokens = ReturnType<typeof highlightLines>[number];
function renderTokens(nodes: Tokens): ReactNode {
  return nodes.map((n, i) => {
    if (n.type === "text") return n.value;
    const names = n.properties?.className;
    return (
      <span key={i} className={Array.isArray(names) ? names.join(" ") : undefined}>
        {renderTokens(n.children ?? [])}
      </span>
    );
  });
}

function paint(lines: Line[], language: string) {
  if (!lines.length || !language || lines.some((line) => line.text.length > 4000)) return;
  // Keep deleted and added versions separate so a removed comment can't colour new code.
  const side = (old: boolean) => {
    const source = lines.filter((line) => line.kind !== (old ? "add" : "del"));
    const tokens = highlightLines(language, source.map((line) => line.text).join("\n"));
    if (tokens.length !== source.length) return;
    source.forEach((line, i) => {
      if (!old || line.kind === "del") line.code = renderTokens(tokens[i]);
    });
  };
  side(false);
  if (lines.some((line) => line.kind === "del")) side(true);
}

const LIMIT = 2000;
function readPatch(path: string, patch: string) {
  const extension = path.toLowerCase().split(/[./]/).pop() ?? "";
  const language = /^(c|m)?[jt]sx?$/.test(extension)
    ? extension.includes("ts")
      ? "ts"
      : "js"
    : extension;
  const binary = /^(?:GIT binary patch|Binary file)/m.test(patch);
  const rows: Line[] = [];
  let added = 0,
    removed = 0;
  let before = 0,
    after = 0;
  let hunk: Line[] | undefined;
  const raw = binary ? [] : patch.replace(/\n$/, "").split("\n");
  const hasHunks = /^@@ -\d+/m.test(patch);
  const finish = () => {
    if (hunk && patch.length <= 128 * 1024) paint(hunk, language);
  };
  for (const text of raw) {
    const header = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(text);
    if (header) {
      finish();
      before = Number(header[1]);
      after = Number(header[2]);
      hunk = [];
      rows.push({ kind: "hunk", text });
    } else if (hunk && /^[ +-]/.test(text)) {
      const kind = text[0] === "+" ? "add" : text[0] === "-" ? "del" : "context";
      if (kind === "add") added++;
      if (kind === "del") removed++;
      const line: Line = {
        kind,
        text: text.slice(1),
        before: kind === "add" ? undefined : before++,
        after: kind === "del" ? undefined : after++,
      };
      if (rows.length < LIMIT) hunk.push(line);
      rows.push(line);
    } else if (!hasHunks || !/^(diff --git |index |--- |\+\+\+ )/.test(text)) {
      rows.push({ kind: "meta", text });
    }
  }
  finish();
  return { rows: rows.slice(0, LIMIT), truncated: rows.length > LIMIT, added, removed, binary };
}

export function useReviewDiff(path = "", patch = "") {
  return useMemo(() => readPatch(path, patch), [path, patch]);
}
type Diff = ReturnType<typeof readPatch>;
export type Selection = [number, number];
export function reviewLocation({ rows }: Diff, range?: Selection) {
  if (!range) return "whole file";
  const number = (row: Line) => row.after ?? `old ${row.before}`;
  const first = Math.min(...range),
    last = Math.max(...range);
  return `${number(rows[first])}${first === last ? "" : `–${number(rows[last])}`}`;
}

export function ReviewBack({
  onClick,
  label = "Back to files",
}: {
  onClick: () => void;
  label?: string;
}) {
  return (
    <button
      autoFocus
      type="button"
      className="key key-sm review-back"
      onClick={onClick}
      title={`${label} (Esc)`}
    >
      <Icon name="back" size={13} />
      {label}
    </button>
  );
}

export function ReviewWait({ label }: { label: string }) {
  return (
    <div className="review-wait" role="status" aria-label={label}>
      {[30, 68, 48, 58, 37, 52].map((width, i) => (
        <Skeleton key={i} width={`${width}%`} still={i > 1} />
      ))}
    </div>
  );
}

export function ReviewHeading({ path, diff }: { path: string; diff: Diff }) {
  const split = path.lastIndexOf("/");
  return (
    <div className="review-heading" title={path}>
      <FileIcon name={path} size={16} />
      <span className="review-path">
        <strong>{path.slice(split + 1)}</strong>
        {split > 0 && <span>{path.slice(0, split)}</span>}
      </span>
      <span className="git-delta">
        {diff.added > 0 && <span className="git-add">+{diff.added}</span>}
        {diff.removed > 0 && <span className="git-del">−{diff.removed}</span>}
      </span>
    </div>
  );
}

export const ReviewDiff = memo(function ReviewDiff({
  diff,
  range,
  onSelect,
}: {
  diff: Diff;
  range?: Selection;
  onSelect?: (range: Selection) => void;
}) {
  const [cursor, setCursor] = useState<number>();
  const active =
    cursor ??
    range?.[1] ??
    diff.rows.findIndex((r) => r.before !== undefined || r.after !== undefined);
  if (diff.binary)
    return (
      <p className="review-info">
        <Icon name="file" />
        Binary file. No text diff available.
      </p>
    );
  return (
    <div className="review-diff" role="region" aria-label="File diff" tabIndex={0}>
      {diff.rows.map(({ kind, text, before, after, code }, i) => {
        if (kind === "hunk" || kind === "meta")
          return (
            <div key={i} className={`review-${kind}`}>
              {text}
            </div>
          );
        const content = (
          <>
            <span className="review-number old">{before}</span>
            <span className="review-number">{after}</span>
            <span className="review-sign">{kind === "add" ? "+" : kind === "del" ? "−" : ""}</span>
            <code>{code ?? text}</code>
          </>
        );
        if (!onSelect)
          return (
            <div key={i} className="review-line" data-kind={kind}>
              {content}
            </div>
          );
        const choose = (shift: boolean) => onSelect([shift && range ? range[0] : i, i]);
        return (
          <button
            key={i}
            type="button"
            className="review-line"
            data-kind={kind}
            aria-label={`${kind === "del" ? "Removed line" : kind === "add" ? "Added line" : "Line"} ${after ?? before}: ${text}`}
            aria-pressed={!!range && i >= Math.min(...range) && i <= Math.max(...range)}
            tabIndex={i === active ? 0 : -1}
            onFocus={() => setCursor(i)}
            onClick={(e) => choose(e.shiftKey)}
            onKeyDown={(e) => {
              if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
              e.preventDefault();
              const step = e.key === "ArrowUp" ? -1 : 1;
              let j = i + step;
              while (
                diff.rows[j] &&
                diff.rows[j].before === undefined &&
                diff.rows[j].after === undefined
              )
                j += step;
              if (!diff.rows[j]) return;
              const next = e.currentTarget.parentElement?.children[j] as HTMLButtonElement;
              next.focus();
              if (e.shiftKey) onSelect([range?.[0] ?? i, j]);
            }}
          >
            {content}
          </button>
        );
      })}
      {diff.truncated && <p className="review-info">Only the first 2,000 lines are shown.</p>}
    </div>
  );
});
