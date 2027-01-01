import { useCallback, useEffect, useLayoutEffect, useRef, useState, lazy, Suspense } from "react";
import { ShareReviewButton } from "./ShareReviewButton";
import { GitMergeImpact } from "./GitMergeImpact";
import { undoTurn, type TurnUndo, getGitReview, type GitReview, type TurnReview } from "./agent";
import { FileIcon } from "./FileIcon";
import { Icon } from "./Icon";
import { autosizeComposer } from "./composer-autosize";
import { pinSize, usePresenceList } from "./usePresenceList";
import { prefersReducedMotion } from "./transcript-motion";
import {
  ReviewBack,
  ReviewDiff,
  ReviewHeading,
  ReviewWait,
  useReviewDiff,
  reviewLocation,
  type Selection,
} from "./ReviewDiff";

const ChangeTour = lazy(() => import("./ChangeTour").then((m) => ({ default: m.ChangeTour })));
type Scope = "turn" | "all" | "staged";
// ui-design: keep middot-join — Studio separates paths and review locations with this mark.
const labels = { turn: "This turn", all: "All changes", staged: "Staged" };
const NOTE_EXIT_MS = 220;
interface Note {
  id: string;
  file: string;
  range: string;
  body: string;
  scope: Scope;
}
interface Draft {
  body: string;
  range?: Selection;
  patch?: string;
}

function NoteField({
  value,
  onChange,
  placeholder,
  onSave,
  enabled,
  editing,
}: {
  value: string;
  onChange: (text: string) => void;
  placeholder: string;
  onSave: () => void;
  enabled: boolean;
  editing: boolean;
}) {
  const action = editing ? "Save changes" : "Add note";
  const input = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    el.setAttribute("writingsuggestions", "false");
    if (typeof ResizeObserver === "undefined") return;
    let width = el.clientWidth;
    let height = window.innerHeight;
    let frame = 0;
    const observer = new ResizeObserver(() => {
      if (el.clientWidth === width && window.innerHeight === height) return;
      width = el.clientWidth;
      height = window.innerHeight;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => autosizeComposer(el, null, false, true));
    });
    observer.observe(el);
    observer.observe(document.documentElement);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);
  useLayoutEffect(() => {
    autosizeComposer(input.current, null);
  }, [value]);
  useLayoutEffect(() => {
    if (editing) input.current?.focus();
  }, [editing]);
  function save() {
    if (!enabled) return;
    onSave();
    input.current?.focus();
  }
  return (
    <div className="deck-box">
      <div className="deck-main">
        <div className="deck-compose">
          <div className="inputwrap">
            <div className="inputrow">
              <div className="input-stack">
                <textarea
                  className="input"
                  id="git-review-note"
                  ref={input}
                  aria-label={editing ? "Edit private note" : "Private review note"}
                  placeholder={placeholder}
                  maxLength={2000}
                  rows={1}
                  value={value}
                  onChange={(e) => onChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      save();
                    }
                  }}
                />
              </div>
              <div className="inputactions-trailing">
                <button
                  type="button"
                  title={action}
                  className="icon-circle icon-circle-primary send-key"
                  disabled={!enabled}
                  onClick={save}
                >
                  <Icon name="check" size={16} />
                  <span className="sr-only">{action}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function GitReviewPane({
  pending = false,
  shareId,
  turn,
  initialTurn,
  running,
  onSend,
  children,
}: {
  pending?: boolean;
  shareId?: string;
  turn?: TurnReview;
  initialTurn?: boolean;
  running: boolean;
  onSend?: (text: string, label: string) => Promise<boolean>;
  children: (open: (path: string) => void) => React.ReactNode;
}) {
  const [undo, setUndo] = useState<TurnUndo>();
  const [undoBusy, setUndoBusy] = useState(false);
  const [undoError, setUndoError] = useState("");
  async function reverse(confirmation?: string) {
    if (!turn || undoBusy || running) return;
    setUndoBusy(true);
    setUndoError("");
    try {
      setUndo(await undoTurn(turn.runId, confirmation));
    } catch {
      setUndo(undefined);
      setUndoError(
        "Undo unavailable. Check that this isolated worktree, branch and index are unchanged and not in use.",
      );
    } finally {
      setUndoBusy(false);
    }
  }
  const [tour, showTour] = useState(false);
  const [scope, setScope] = useState<Scope>(initialTurn && turn ? "turn" : "all");
  const [file, setFile] = useState<string>();
  const [refresh, retry] = useState(0);
  const [result, setResult] = useState<GitReview>();
  const [failure, setFailure] = useState("");
  const [range, setRange] = useState<Selection>();
  const savedScroll = useRef(0);
  const drafts = useRef(new Map<string, Draft>());
  const list = useRef<HTMLDivElement>(null);
  const explain = useRef<HTMLButtonElement>(null);
  const returnTo = useRef<{ path: string; top: number } | null>(null);
  const [changed, setChanged] = useState(false);
  const [notes, setNotes] = useState<Note[]>([]);
  const nextNote = useRef(0);
  const immediate = prefersReducedMotion() || typeof Element.prototype.animate !== "function";
  const shownNotes = usePresenceList(
    notes,
    (n) => n.id,
    NOTE_EXIT_MS,
    immediate ? notes.length : 0,
  );
  const shownCount = notes.length || shownNotes.length;
  const [edit, setEdit] = useState<{ note: Note; body: string }>();
  const noteList = useRef<HTMLUListElement>(null);
  const previousCount = useRef(0);
  useLayoutEffect(() => {
    const el = noteList.current;
    if (el && notes.length > previousCount.current) el.scrollTop = el.scrollHeight;
    previousCount.current = notes.length;
  }, [notes.length]);
  const editButton = useRef<HTMLButtonElement | null>(null);
  const [sending, setSending] = useState(false);
  const [draft, setDraft] = useState("");
  useLayoutEffect(() => {
    const host = list.current;
    if (file || tour || !host) return;
    return () => {
      savedScroll.current = host.scrollTop;
    };
  }, [file, scope, tour]);
  useEffect(() => {
    let live = true;
    setFailure("");
    setResult(undefined);
    setRange(undefined);
    setChanged(false);
    if (pending || (scope === "all" && !file)) return;
    getGitReview(
      scope,
      scope !== "turn" && file ? [file] : undefined,
      scope === "turn" ? turn?.runId : undefined,
    ).then(
      (r) => {
        if (!live) return;
        setResult(r);
        const saved = file ? drafts.current.get(`${scope}:${file}`) : undefined;
        setDraft(saved?.body ?? "");
        if (saved && saved.range) {
          if (saved.patch === r.files.find((f) => f.path === file)?.patch) setRange(saved.range);
          else setChanged(true);
        }
      },
      () => {
        if (live)
          setFailure(
            scope === "turn"
              ? "Turn snapshot unavailable or expired. Review all changes instead."
              : "Patch unavailable. The checkout may have changed.",
          );
      },
    );
    return () => {
      live = false;
    };
  }, [pending, scope, turn?.runId, file, refresh]);
  const selected = result?.files.find((f) => f.path === file);
  const diff = useReviewDiff(file, selected?.patch);
  const location = reviewLocation(diff, range);
  const chooseLine = useCallback((selection: Selection) => {
    setChanged(false);
    setRange(selection);
  }, []);
  const openFile = (name: string) => {
    setResult(undefined);
    setFile(name);
  };
  const clearDraft = () => {
    drafts.current.delete(`${scope}:${file}`);
    setDraft("");
    setChanged(false);
    setRange(undefined);
  };
  const back = () => {
    if (!file) return;
    returnTo.current = { path: file, top: savedScroll.current };
    if (result) {
      if (draft) {
        const prior = drafts.current.get(`${scope}:${file}`);
        drafts.current.set(`${scope}:${file}`, {
          body: draft,
          range: changed ? prior?.range : range,
          patch: changed ? prior?.patch : range ? selected?.patch : undefined,
        });
      } else drafts.current.delete(`${scope}:${file}`);
    }
    setDraft("");
    setRange(undefined);
    setResult(undefined);
    setFailure("");
    setFile(undefined);
  };
  useLayoutEffect(() => {
    if (file || tour || !returnTo.current || !list.current || (scope !== "all" && !result)) return;
    const { path, top } = returnTo.current;
    returnTo.current = null;
    list.current.scrollTop = top;
    const row = Array.from(
      list.current.querySelectorAll<HTMLButtonElement>("[data-review-file]"),
    ).find((el) => el.dataset.reviewFile === path);
    (row ?? explain.current)?.focus({ preventScroll: true });
  }, [file, scope, result, tour]);
  const closeTour = () => {
    showTour(false);
    requestAnimationFrame(() => explain.current?.focus({ preventScroll: true }));
  };
  const canSend = !!onSend && !sending && !running && !draft.trim() && !edit && notes.length > 0;
  const send = async () => {
    if (!canSend) return;
    const text = notes
      .map((n, i) => `${i + 1}. ${labels[n.scope]} · ${n.file}:${n.range}\n${n.body}`)
      .join("\n\n");
    setSending(true);
    try {
      const accepted = await onSend(
        `Address these review notes. Check the current files first.\n\n${text}`,
        "Review notes",
      ).catch(() => false);
      if (accepted) setNotes((current) => current.filter((note) => !notes.includes(note)));
    } finally {
      setSending(false);
    }
  };
  if (tour)
    return (
      <div
        className="git-review"
        onKeyDown={(e) => {
          if (e.key === "Escape" && !e.defaultPrevented) {
            e.preventDefault();
            closeTour();
          }
        }}
      >
        <Suspense fallback={<ReviewWait label="Opening change tour" />}>
          <ChangeTour scope={scope} path={file} runId={turn?.runId} onClose={closeTour} />
        </Suspense>
      </div>
    );
  const finishEdit = () => {
    setEdit(undefined);
    requestAnimationFrame(() => editButton.current?.focus({ preventScroll: true }));
  };
  const canSave = edit ? !!edit.body.trim() : !!draft.trim() && notes.length < 20 && !changed;
  const saveNote = () => {
    if (!canSave) return;
    if (edit) {
      setNotes(notes.map((n) => (n === edit.note ? { ...n, body: edit.body.trim() } : n)));
      finishEdit();
      return;
    }
    if (!file) return;
    setNotes([
      ...notes,
      { id: String(++nextNote.current), file, scope, range: location, body: draft.trim() },
    ]);
    clearDraft();
  };
  return (
    <div
      className="git-review"
      onKeyDown={(e) => {
        if (
          (edit || file) &&
          e.key === "Escape" &&
          !e.defaultPrevented &&
          !e.nativeEvent.isComposing &&
          e.currentTarget.contains(e.target as Node)
        ) {
          e.preventDefault();
          if (edit) finishEdit();
          else back();
        }
      }}
    >
      <div className="review-actions" role="group" aria-label="Changes to review" inert={pending}>
        {file ? (
          <ReviewBack onClick={back} />
        ) : (
          <div className="review-scopes">
            {(["turn", "all", "staged"] as const).map((s) =>
              s === "turn" && !turn ? null : (
                <button
                  key={s}
                  className="key key-sm"
                  type="button"
                  aria-pressed={scope === s}
                  onClick={() => {
                    setScope(s);
                    setResult(undefined);
                    retry((v) => v + 1);
                  }}
                >
                  {labels[s]}
                </button>
              ),
            )}
          </div>
        )}
        <div className="review-tools">
          <button ref={explain} className="key key-sm" type="button" onClick={() => showTour(true)}>
            <Icon name="diff" />
            Explain changes
          </button>
          {shareId && (
            <ShareReviewButton
              source={{
                conversationId: shareId,
                scope,
                runId: scope === "turn" ? turn?.runId : undefined,
              }}
            />
          )}
        </div>
      </div>
      {file && <ReviewHeading path={file} diff={diff} />}
      <div className="review-content" ref={list} key={file ?? scope}>
        {!pending && !file && scope === "turn" && turn && (
          <>
            {!undo && (
              <button
                type="button"
                className="key key-sm"
                title="Requires an unchanged, isolated GG worktree"
                disabled={turn.uncertain || !!turn.omitted || undoBusy || running}
                onClick={() => void reverse()}
              >
                Undo this turn
              </button>
            )}
            {undo &&
              ("recovery" in undo ? (
                <p role="status">Turn undone. Recovery copy: {undo.recovery}</p>
              ) : (
                <section aria-label="Reverse patch">
                  <p>
                    Restore these files to their state before this turn? A recovery copy will be
                    saved.
                  </p>
                  <pre className="review-patch">{undo.patch}</pre>
                  <button
                    type="button"
                    className="key"
                    disabled={undoBusy || running}
                    onClick={() => void reverse(undo.confirmation)}
                  >
                    Confirm undo
                  </button>
                  <button
                    type="button"
                    className="key"
                    disabled={undoBusy}
                    onClick={() => setUndo(undefined)}
                  >
                    Cancel
                  </button>
                </section>
              ))}
            {undoError && <p role="alert">{undoError}</p>}
          </>
        )}
        {scope === "turn" && turn?.uncertain && (
          <p className="review-info">May include other edits made during this turn.</p>
        )}
        {result?.omitted && (
          <p className="review-info" role="status">
            <Icon name="info" />
            {result.omitted}
          </p>
        )}
        {!file && scope === "all" ? (
          children(openFile)
        ) : failure ? (
          <div className="review-info" role="alert">
            <Icon name="warn" />
            {failure}
            <button type="button" className="key key-sm" onClick={() => retry((v) => v + 1)}>
              <Icon name="reload" />
              Retry
            </button>
          </div>
        ) : !result ? (
          <ReviewWait label={file ? "Reading file changes" : "Reading changed files"} />
        ) : !file ? (
          result.files.length ? (
            result.files.map((f) => (
              <button
                className="sp-row"
                type="button"
                key={f.path}
                title={f.path}
                data-review-file={f.path}
                onClick={() => openFile(f.path)}
              >
                <FileIcon name={f.path} />
                <span className="sp-row-text sp-row-name">{f.path}</span>
                <Icon name="chevr" size={12} />
              </button>
            ))
          ) : (
            <p className="sp-empty">
              {scope === "staged" ? "Nothing staged." : "No patch to show."}
            </p>
          )
        ) : selected?.patch ? (
          <>
            {scope === "staged" && result.selection.fingerprint && (
              <GitMergeImpact key={result.selection.fingerprint} selection={result.selection} />
            )}
            <ReviewDiff diff={diff} range={range} onSelect={chooseLine} />
          </>
        ) : (
          <p className="review-info" role="status">
            <Icon name="info" />
            No patch available for this file.
          </p>
        )}
      </div>
      {!!shownNotes.length && (
        <div
          className="review-notes"
          inert={!notes.length}
          aria-hidden={!notes.length || undefined}
        >
          <div className="review-note-head">
            <strong>Private notes</strong>
            <button type="button" className="key key-sm" disabled={!canSend} onClick={send}>
              <Icon name="send" />
              Send {shownCount} {shownCount === 1 ? "note" : "notes"}
            </button>
          </div>
          <ul ref={noteList} className="review-note-list" aria-label="Private notes">
            {shownNotes.map(({ item: n, key, leaving }, i) => {
              const number = (leaving ? i : notes.indexOf(n)) + 1;
              return (
                <li
                  key={key}
                  ref={leaving ? pinSize : undefined}
                  className="review-saved"
                  inert={leaving}
                  aria-hidden={leaving || undefined}
                  aria-current={n === edit?.note || undefined}
                >
                  <div className="review-note-copy">
                    <div className="review-note-location">
                      <FileIcon name={n.file} size={13} />
                      <span>{n.range === "whole file" ? n.file : `${n.file}:${n.range}`}</span>
                    </div>
                    <p>{n.body}</p>
                  </div>
                  <div className="sp-row-acts">
                    <button
                      type="button"
                      className="key sp-icon"
                      title="Edit note"
                      aria-label={`Edit note ${number}`}
                      disabled={!!edit || sending}
                      onClick={(e) => {
                        editButton.current = e.currentTarget;
                        setEdit({ note: n, body: n.body });
                      }}
                    >
                      <Icon name="pen" />
                    </button>
                    <button
                      type="button"
                      className="key sp-icon"
                      title="Remove note"
                      aria-label={`Remove note ${number}`}
                      disabled={!!edit || sending}
                      onClick={(e) => {
                        if (e.detail === 0) {
                          const editor = e.currentTarget
                            .closest(".git-review")
                            ?.querySelector("textarea");
                          (editor ?? explain.current)?.focus({ preventScroll: true });
                        }
                        setNotes(notes.filter((v) => v !== n));
                      }}
                    >
                      <Icon name="trash" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {(edit || (file && (selected?.patch || draft) && !failure && result)) && (
        <div className="deck review-editor">
          <NoteField
            editing={!!edit}
            value={edit?.body ?? draft}
            placeholder={
              edit
                ? "Edit private note…"
                : range
                  ? `Private note on ${location}…`
                  : "Add a private note…"
            }
            onChange={edit ? (body) => setEdit({ ...edit, body }) : setDraft}
            onSave={saveNote}
            enabled={canSave}
          />
          <div className="deck-rail review-note-head">
            <label htmlFor="git-review-note">
              <Icon name="pen" />
              {edit ? "Editing private note" : "Private note"}
            </label>
            {edit ? (
              <button type="button" className="key key-sm" onClick={finishEdit}>
                Cancel
              </button>
            ) : range || changed ? (
              <button
                type="button"
                className="key key-sm"
                onClick={() => {
                  setRange(undefined);
                  setChanged(false);
                }}
                title="Use whole file"
              >
                {changed
                  ? "Patch changed. Use whole file"
                  : `${range?.[0] === range?.[1] ? "Line" : "Lines"} ${location}`}
                <Icon name="close" size={11} />
              </button>
            ) : (
              <span>
                {notes.length >= 20
                  ? "20 notes added"
                  : diff.binary
                    ? "Whole file"
                    : "Select a line or Shift-click a range"}
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
