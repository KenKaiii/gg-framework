import { useEffect, useState } from "react";
import { getGitReview, type GitReview } from "./agent";

import { Icon } from "./Icon";
import { ReviewBack, ReviewDiff, ReviewHeading, ReviewWait, useReviewDiff } from "./ReviewDiff";

type Scope = "turn" | "all" | "staged";

async function read(scope: Scope, path?: string, runId?: string) {
  if (scope === "turn") {
    const review = await getGitReview(scope, undefined, runId);
    return path ? { ...review, files: review.files.filter((f) => f.path === path) } : review;
  }
  if (scope === "all" || path) return getGitReview(scope, path ? [path] : undefined);
  const list = await getGitReview(scope);
  if (!list.files.length) return list;
  const selection = await getGitReview(
    scope,
    list.files.map((f) => f.path),
  );
  return {
    ...selection,
    omitted: [list.omitted, selection.omitted].filter(Boolean).join(" ") || undefined,
  };
}

function describe(path: string, patch: string) {
  if (!patch) return "Patch omitted. Open a smaller selection to inspect it.";
  if (/^(?:GIT binary patch|Binary file)/m.test(patch))
    return "Binary change. No line-level explanation is available.";
  const lines = patch.split("\n");
  const start = lines.findIndex((line) => line.startsWith("@@"));
  if (start < 0) return "Metadata change. Inspect the file names and modes below.";
  const added = lines.slice(start).filter((line) => line.startsWith("+"));
  const removed = lines.slice(start).filter((line) => line.startsWith("-"));
  if (/\.mdx?$/i.test(path)) {
    const headings = added.flatMap((line) => line.match(/^\+#{1,6}\s+(.+)/)?.[1] ?? []).slice(0, 3);
    if (headings.length) return `New or edited headings: ${headings.join(", ")}.`;
  }
  const symbols = added
    .flatMap(
      (line) =>
        line.match(
          /^\+\s*(?:export\s+)?(?:async\s+)?(?:function|class|interface|type|const|fn|def|struct)\s+([\w$]+)/,
        )?.[1] ?? [],
    )
    .slice(0, 4);
  if (symbols.length) return `New or edited declarations: ${symbols.join(", ")}.`;
  const count = (n: number) => `${n} ${n === 1 ? "line" : "lines"}`;
  if (!removed.length) return `Adds ${count(added.length)}.`;
  if (!added.length) return `Removes ${count(removed.length)}.`;
  return `Replaces ${count(removed.length)} with ${count(added.length)}.`;
}

// ui-design: keep middot-join — Studio separates paths and review locations with this mark.
export function ChangeTour({
  scope,
  path,
  runId,
  onClose,
}: {
  scope: Scope;
  path?: string;
  runId?: string;
  onClose: () => void;
}) {
  const [snapshot, setSnapshot] = useState<GitReview>();
  const [index, move] = useState(0);
  const [revision, refresh] = useState(0);
  const [warning, warn] = useState("");
  useEffect(() => {
    let active = true;
    setSnapshot(undefined);
    move(0);
    warn("");
    void read(scope, path, runId).then(
      (data) => {
        if (active) setSnapshot(data);
      },
      () => {
        if (active) warn("Patch unavailable. Refresh to retry.");
      },
    );
    return () => {
      active = false;
    };
  }, [scope, path, runId, revision]);
  useEffect(() => {
    if (!snapshot || scope === "turn") return;
    let active = true;
    const check = () =>
      void read(scope, path).then(
        (result) => {
          if (active && JSON.stringify(result.files) !== JSON.stringify(snapshot.files))
            warn("The patch changed. Refresh before relying on this tour.");
        },
        () => {
          if (active) warn("The checkout could not be rechecked.");
        },
      );
    window.addEventListener("focus", check);
    return () => {
      active = false;
      window.removeEventListener("focus", check);
    };
  }, [scope, path, snapshot]);
  const file = snapshot?.files[index];
  const diff = useReviewDiff(file?.path, file?.patch);
  const loading = !snapshot && !warning;
  return (
    <section className="review-tour" aria-label="Explain changes">
      <div className="review-actions">
        <ReviewBack label={path ? "Back to diff" : "Back to files"} onClick={onClose} />
        <div className="review-tools">
          <button
            type="button"
            className="key sp-icon"
            title="Refresh"
            aria-label="Refresh"
            disabled={loading}
            onClick={() => refresh((v) => v + 1)}
          >
            <Icon name="reload" />
          </button>
          {snapshot && snapshot.files.length > 1 && (
            <>
              <button
                type="button"
                className="key key-sm tour-step"
                aria-label="Previous"
                title="Previous"
                disabled={!index}
                onClick={() => move(index - 1)}
              >
                <Icon name="back" size={12} />
                <span>Previous</span>
              </button>
              <span className="tour-count" aria-live="polite">
                {index + 1} / {snapshot.files.length}
              </span>
              <button
                type="button"
                className="key key-sm tour-step"
                aria-label="Next"
                title="Next"
                disabled={index + 1 >= snapshot.files.length}
                onClick={() => move(index + 1)}
              >
                <span>Next</span>
                <Icon name="chevr" size={12} />
              </button>
            </>
          )}
        </div>
      </div>
      {file && <ReviewHeading path={file.path} diff={diff} />}
      <div className="review-content" key={file?.path}>
        {warning && (
          <div className="review-info" role="alert">
            <Icon name="warn" />
            {warning}
            <button type="button" className="key key-sm" onClick={() => refresh((v) => v + 1)}>
              Retry
            </button>
          </div>
        )}
        {loading && <ReviewWait label="Reading changes" />}
        {snapshot && !file && (
          <p className="review-info">
            <Icon name="info" />
            No files in this selection.
          </p>
        )}
        {file && (
          <>
            <div className="tour-summary">
              <Icon name="diff" size={16} />
              <span>{describe(file.path, file.patch)}</span>
            </div>
            {file.patch && !diff.binary && <ReviewDiff diff={diff} />}
          </>
        )}
      </div>
      <div className="tour-foot">
        <span>
          <Icon name="info" />
          {scope === "turn" ? "Turn snapshot" : "Diff only"} · No checks run
        </span>
        {snapshot?.omitted && (
          <span role="status">
            <Icon name="warn" />
            {snapshot.omitted}
          </span>
        )}
      </div>
    </section>
  );
}
