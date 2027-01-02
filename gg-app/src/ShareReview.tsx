import { useEffect, useState } from "react";
import { reviewExport, saveReview, type ShareReviewSource, type ShareReviewResult } from "./agent";
import { Modal } from "./Modal";
import { Skeleton } from "./Skeleton";
import { FileIcon } from "./FileIcon";
import { Icon } from "./Icon";
import "./ShareReview.css";

const LIMIT = 100;

export function ShareReview({
  source,
  onClose,
}: {
  source: ShareReviewSource;
  onClose: () => void;
}) {
  const [choices, setChoices] = useState<ShareReviewResult>();
  const [selected, select] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [selectedOnly, showSelected] = useState(false);
  const [filesFolded, foldFiles] = useState(false);
  const [preview, setPreview] = useState<ShareReviewResult>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [retry, refresh] = useState(0);
  const { conversationId, scope, runId } = source;
  useEffect(() => {
    let live = true;
    setChoices(undefined);
    select([]);
    showSelected(false);
    setQuery("");
    foldFiles(false);
    setPreview(undefined);
    setError("");
    void reviewExport({ conversationId, scope, runId }).then(
      (data) => {
        if (live) setChoices(data);
      },
      () => {
        if (live) setError("Review unavailable. Check this conversation and checkout.");
      },
    );
    return () => {
      live = false;
    };
  }, [conversationId, scope, runId, retry]);
  async function advance() {
    if (busy || !selected.length || selected.length > LIMIT) return;
    setBusy(true);
    setError("");
    try {
      if (preview?.digest) {
        if (await saveReview({ ...source, selected, digest: preview.digest })) onClose();
      } else setPreview(await reviewExport({ ...source, selected }));
    } catch {
      setError(
        "Check for changed files, missing evidence or media over 12 MB. Save under a new name.",
      );
      setPreview(undefined);
    } finally {
      setBusy(false);
    }
  }
  const checked = new Set(selected);
  const search = query.trim().toLowerCase();
  const items = choices?.choices ?? [];
  const visible = items.filter(
    (c) => (!selectedOnly || checked.has(c.id)) && c.label.toLowerCase().includes(search),
  );
  function toggle(ids: string[], include: boolean) {
    if (busy || preview) return;
    const next = new Set(selected);
    for (const id of ids) {
      if (include) next.add(id);
      else next.delete(id);
    }
    if (next.size > LIMIT) return;
    setPreview(undefined);
    setError("");
    select([...next]);
    if (!next.size) showSelected(false);
  }
  return (
    <Modal className="share-review" title="Share review" onClose={onClose}>
      <div className="share-caption">
        <Icon name={preview ? "eye" : "key"} />
        {preview
          ? "Check the preview for private details before saving."
          : "Local HTML file. Nothing is uploaded."}
      </div>
      {preview?.html ? (
        <iframe
          className="code-preview-frame review-document"
          title="Selected review preview"
          sandbox=""
          srcDoc={preview.html}
        />
      ) : (
        <>
          {items.length > 6 && (
            <div className="share-tools">
              <div className="share-search">
                <Icon name="search" />
                <input
                  type="search"
                  aria-label="Filter files and Proofs"
                  placeholder="Filter files and Proofs"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  disabled={busy}
                />
                {query && (
                  <button
                    type="button"
                    className="key sp-icon"
                    aria-label="Clear filter"
                    onClick={() => setQuery("")}
                  >
                    <Icon name="close" size={12} />
                  </button>
                )}
              </div>
              <button
                type="button"
                className="key key-sm"
                aria-pressed={selectedOnly}
                disabled={!selected.length || busy}
                onClick={() => {
                  setQuery("");
                  showSelected((v) => !v);
                }}
              >
                <Icon name="check" size={12} /> Selected
              </button>
            </div>
          )}
          <div className="share-items" key={`${query}:${selectedOnly}`}>
            {!choices && !error && (
              <div className="share-wait" role="status" aria-label="Finding changes and evidence">
                <Skeleton width="40%" />
                <Skeleton width="68%" />
                <Skeleton width="55%" />
              </div>
            )}
            {choices && !items.length && (
              <p className="share-caption">No files or Proofs available to share.</p>
            )}
            {!!items.length && !visible.length && (
              <p className="share-caption">No matches. Try a file or folder name.</p>
            )}
            {(["file", "evidence"] as const).map((kind) => {
              const group = visible.filter((c) => c.kind === kind);
              if (!group.length) return null;
              const label = kind === "file" ? "Changed files" : "Proofs";
              const foldable =
                kind === "file" &&
                !search &&
                !selectedOnly &&
                items.length > 6 &&
                items.some((c) => c.kind === "evidence");
              const folded = foldable && filesFolded;
              const ids = group.map((c) => c.id);
              const remaining = ids.filter((id) => !checked.has(id));
              const all = !remaining.length;
              const room = LIMIT - selected.length;
              const bulk = all
                ? search
                  ? "Clear matches"
                  : "Clear all"
                : remaining.length > room
                  ? `Select ${room}`
                  : search
                    ? "Select matches"
                    : "Select all";
              return (
                <section key={kind} aria-label={label}>
                  <div className="share-group">
                    {foldable ? (
                      <button
                        type="button"
                        className="share-fold"
                        aria-expanded={!folded}
                        onClick={() => foldFiles(!folded)}
                      >
                        <Icon name={folded ? "chevr" : "chev"} size={12} />
                        <strong>{label}</strong>
                      </button>
                    ) : (
                      <strong>{label}</strong>
                    )}
                    <span>{group.length}</span>
                    {!folded && group.length > 1 && (all || room > 0) && (
                      <button
                        type="button"
                        className="key key-sm"
                        disabled={busy}
                        onClick={() => toggle(all ? ids : remaining.slice(0, room), !all)}
                      >
                        {bulk}
                      </button>
                    )}
                  </div>
                  {!folded &&
                    group.map((item) => {
                      const cut = kind === "file" ? item.label.lastIndexOf("/") : -1;
                      return (
                        <label key={item.id} className="share-row" title={item.label}>
                          <input
                            type="checkbox"
                            disabled={busy || (!room && !checked.has(item.id))}
                            aria-label={item.label}
                            checked={checked.has(item.id)}
                            onChange={(e) => toggle([item.id], e.target.checked)}
                          />
                          {kind === "file" ? <FileIcon name={item.label} /> : <Icon name="eye" />}
                          <span className="share-name">{item.label.slice(cut + 1)}</span>
                          {cut > 0 && (
                            <span className="share-folder">{item.label.slice(0, cut)}</span>
                          )}
                        </label>
                      );
                    })}
                </section>
              );
            })}
          </div>
          {selected.length === LIMIT && (
            <p role="status" className="share-caption">
              100 items selected. Deselect an item to add another.
            </p>
          )}
          {choices?.warning && (
            <p role="status" className="share-caption">
              <Icon name="info" />
              {choices.warning}
            </p>
          )}
        </>
      )}
      {error && (
        <div role="alert" className="share-caption">
          <Icon name="warn" />
          {error}
          <button type="button" className="key key-sm" onClick={() => refresh((r) => r + 1)}>
            Reload
          </button>
        </div>
      )}
      <div className="share-footer">
        {preview ? (
          <button
            type="button"
            className="key key-sm"
            disabled={busy}
            onClick={() => setPreview(undefined)}
          >
            <Icon name="back" size={12} />
            Edit selection
          </button>
        ) : (
          <>
            <span aria-live="polite">{selected.length} selected</span>
            {!!selected.length && (
              <button
                type="button"
                className="key key-sm"
                disabled={busy}
                onClick={() => toggle(selected, false)}
              >
                Clear
              </button>
            )}
          </>
        )}
        <button
          type="button"
          className="key share-primary"
          disabled={busy || !selected.length}
          onClick={() => void advance()}
        >
          <Icon name={preview ? "download" : "eye"} />
          {busy
            ? preview
              ? "Saving…"
              : "Preparing…"
            : preview
              ? "Save HTML"
              : "Preview selection"}
        </button>
      </div>
    </Modal>
  );
}
