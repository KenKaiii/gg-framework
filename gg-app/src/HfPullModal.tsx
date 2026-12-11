import { useEffect, useId, useState } from "react";
import { Modal } from "./Modal";
import { ModalDismissButton } from "./modal-embed";
import { ListSkeleton } from "./Skeleton";
import {
  hfPull,
  hfPullCancel,
  hfPullStatus,
  hfSearch,
  isHfPullEvent,
  subscribe,
  type HfPullState,
  type HfSearchResult,
  type SidecarEvent,
} from "./agent";
import { Field, FormActions, FormField, Pill, SetNote, SetRow, Val } from "./settings-ui";

interface Props {
  onClose: () => void;
}

function formatSize(bytes: number): string {
  if (bytes >= 1_000_000_000) return `${(bytes / 1_000_000_000).toFixed(1)} GB`;
  if (bytes >= 1_000_000) return `${Math.round(bytes / 1_000_000)} MB`;
  return `${Math.max(1, Math.round(bytes / 1000))} KB`;
}

function formatCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 10_000) return `${Math.round(n / 1_000)}K`;
  return n.toLocaleString("en-US");
}

/**
 * Search Hugging Face and pull a model through Ollama, all in one modal:
 * type, pick from the live dropdown, and the download starts. Pull state lives
 * in the sidecar, so closing this modal mid-download never cancels it —
 * reopening (or any later open) reattaches to the running pull.
 */
export function HfPullModal({ onClose }: Props): React.ReactElement {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<HfSearchResult[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [highlight, setHighlight] = useState(0);
  const [pull, setPull] = useState<HfPullState | null>(null);
  // The search view waits for the first status read: a running pull replaces it.
  const [checked, setChecked] = useState(false);
  const [starting, setStarting] = useState(false);
  const searchId = useId();
  const searchHintId = useId();

  // Adopt a still-running pull (opened mid-download), but never a finished one
  // from a previous session with this modal.
  useEffect(() => {
    let cancelled = false;
    void hfPullStatus().then((state) => {
      if (cancelled) return;
      if (state && state.phase !== "success" && state.phase !== "error") setPull(state);
      setChecked(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Progress while this modal is open (works for pulls started elsewhere too).
  useEffect(() => {
    const unsub = subscribe((e: SidecarEvent) => {
      if (isHfPullEvent(e)) setPull(e.data);
    });
    return () => unsub();
  }, []);

  // Debounced search: nothing under 2 chars, and a stale response for an older
  // query must never overwrite a newer one.
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setResults(null);
      setSearching(false);
      setSearchError(null);
      return;
    }
    setSearching(true);
    let live = true;
    const timer = setTimeout(() => {
      void hfSearch(q)
        .then((rows) => {
          if (!live) return;
          setResults(rows);
          setHighlight(0);
          setSearchError(null);
        })
        .catch((e: unknown) => {
          if (!live) return;
          setResults([]);
          setSearchError(e instanceof Error ? e.message : String(e));
        })
        .finally(() => {
          if (live) setSearching(false);
        });
    }, 300);
    return () => {
      live = false;
      clearTimeout(timer);
      setSearching(false);
    };
  }, [query]);

  async function start(repo: string): Promise<void> {
    if (starting) return;
    setStarting(true);
    setSearchError(null);
    try {
      setPull(await hfPull(repo));
    } catch (e) {
      setSearchError(e instanceof Error ? e.message : String(e));
    } finally {
      setStarting(false);
    }
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>): void {
    if (!results || results.length === 0 || pull) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlight((h) => Math.min(h + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlight((h) => Math.max(h - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      void start(results[highlight].id);
    }
  }

  const installing = pull !== null && pull.phase !== "success" && pull.phase !== "error";
  const done = pull?.phase === "success";
  const failed = pull?.phase === "error";

  return (
    <Modal title="Add a Hugging Face model" onClose={onClose} className="hf-modal">
      {!pull && checked && (
        <>
          <FormField
            label="Search"
            htmlFor={searchId}
            hintId={searchHintId}
            hint="Search Hugging Face, then pick a model to download with Ollama."
          >
            <Field
              id={searchId}
              wide
              value={query}
              placeholder="qwen3 coder, smollm2, llama…"
              autoFocus
              role="combobox"
              aria-expanded={results !== null && results.length > 0}
              aria-controls="hf-search-results"
              aria-activedescendant={
                results && results.length > 0 ? `hf-result-${highlight}` : undefined
              }
              aria-autocomplete="list"
              aria-label="Search Hugging Face models"
              aria-describedby={searchHintId}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onKeyDown}
            />
          </FormField>

          {searching && <ListSkeleton rows={3} />}

          {!searching && searchError && <SetNote tone="bad">{searchError}</SetNote>}

          {!searching && results && results.length === 0 && !searchError && (
            <SetNote>No GGUF models matched. Try a shorter search.</SetNote>
          )}

          {/* A combobox's listbox: the field keeps focus and Enter or a click
              picks the highlighted option, so the rows hold no buttons. */}
          {!searching && results && results.length > 0 && (
            <ul
              id="hf-search-results"
              role="listbox"
              aria-label="Hugging Face models"
              className="hf-results"
            >
              {results.map((r, i) => (
                <li
                  key={r.id}
                  id={`hf-result-${i}`}
                  role="option"
                  aria-selected={i === highlight}
                  onMouseEnter={() => setHighlight(i)}
                  onClick={() => void start(r.id)}
                >
                  <SetRow
                    name={r.id}
                    desc={`${formatCount(r.downloads)} downloads · ${formatCount(r.likes)} likes`}
                    on={i === highlight}
                  >
                    {i === highlight && <Val>Download</Val>}
                  </SetRow>
                </li>
              ))}
            </ul>
          )}
          {!searching && starting && <SetNote>Starting download…</SetNote>}
        </>
      )}

      {pull && (
        <div aria-live="polite">
          <SetRow
            name={pull.model}
            desc={
              (pull.sizeBytes > 0 ? `${formatSize(pull.sizeBytes)} · ` : "") +
              (pull.tag ? `${pull.tag} quant` : "default file")
            }
            on={done}
          >
            {done && (
              <Val glyph="✓" tone="ok">
                Installed
              </Val>
            )}
            {failed && (
              <Val glyph="×" tone="bad">
                Failed
              </Val>
            )}
          </SetRow>

          {installing && (
            <>
              <div
                className="hf-progress"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(pull.percent)}
                aria-label={`Downloading ${pull.model}`}
              >
                <div
                  className="hf-progress-fill"
                  style={{ width: `${Math.min(100, Math.max(2, pull.percent))}%` }}
                />
              </div>
              <SetNote>
                {pull.phase === "preparing" && "Contacting Ollama…"}
                {pull.phase === "downloading" &&
                  (pull.detail?.trim() || `${Math.round(pull.percent)}% downloaded`)}
                {pull.phase === "verifying" && "Verifying download…"}
              </SetNote>
            </>
          )}

          {done && <SetNote>It's in Ollama, ready to pick in the model selector.</SetNote>}

          {failed && <SetNote tone="bad">{pull.error ?? "The download failed."}</SetNote>}
        </div>
      )}

      <FormActions>
        {installing && (
          <Pill className="lead" onClick={() => void hfPullCancel()}>
            Cancel download
          </Pill>
        )}
        {(done || failed) && (
          <Pill
            className="lead"
            onClick={() => {
              setPull(null);
              setQuery("");
              setResults(null);
            }}
          >
            Download another
          </Pill>
        )}
        <ModalDismissButton onClick={onClose}>
          {done ? "Done" : installing ? "Hide" : "Close"}
        </ModalDismissButton>
      </FormActions>
    </Modal>
  );
}
