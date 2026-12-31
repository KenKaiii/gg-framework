import { memo, useContext, useLayoutEffect, useRef, useState } from "react";
import { ShareReviewButton } from "./ShareReviewButton";
import { sendKenPrompt } from "./agent";
import { useAnimatedHeight } from "./animated-height";
import { ModelNamesContext } from "./model-switch";
import { modelShortName } from "./model-name";
import { reservedImageProps } from "./image-size";
import { promptLabel } from "./prompt-outline";
import { FileIcon } from "./FileIcon";
import { Icon } from "./Icon";
import { theme } from "./theme";
import { ChatErrorNotice } from "./ChatErrorNotice";
import { openImage } from "./ImageViewer";
import { enterTranscriptRow } from "./transcript-motion";
import { useLiveText } from "./live-text";
import { StreamingMarkdown } from "./StreamingMarkdown";
import { HookNotice } from "./HookNotice";
import { SubAgentFeed } from "./SubAgentFeed";
import { ToolActivity } from "./ToolActivity";
import { CompactionNotice } from "./CompactionNotice";
import { PlanModeLogo } from "./PlanModeLogo";
import { CritterMark } from "./CritterMark";
import { KEN_CRITTER } from "./KenPowerBanner";
import { PlanDecisionNotice, type PlanDecision } from "./PlanDecisionNotice";
import { SecurityNotice } from "./SecurityNotice";
import { AskBand } from "./AskBand";
import { ShellBlock } from "./ShellBlock";
import { PrCard, type PrReply } from "./PrCard";
import type { NextStepsSource, PrRef, QueuedNextEdit } from "./agent";
import { TextArea } from "./settings-ui";
import { Modal } from "./Modal";
import { appendReferencedFiles } from "./ReferencedFiles";
import { appendSkills } from "./SkillChips";
import type { ShellActions } from "./useShellRuns";
import { Markdown } from "./Markdown";
import { ImageGenCard } from "./image-gen/ImageGenCard";
import { ImageCard } from "./ImageCard";
import { VideoCard } from "./VideoCard";
import { ProofCard } from "./ProofCard";
import { segmentDoneMarkers, hasDoneMarker } from "./plan-steps";
import { hidePartialKenLine, stripKenLine } from "./goal-ken-talk";
import { EnhancedSegments } from "./PromptEnhancement";
import { basename } from "./tool-format";
import type { Item } from "./transcript-item";
import type { TimeLabel } from "./time-marker";
import { MessageTime, TimeMarker } from "./TimeMarker";
import { usePlaySkin, type PlayFace, type PlaySkin } from "./play-skin";
import { DotCritter } from "./DotCritter";

// Autopilot Ken's "all clear" line, rotated so the auto-review loop doesn't
// repeat the exact same sentence every time GG Coder's work checks out.
const ALL_CLEAR_VARIATIONS = [
  "All clear. Looks good to me.",
  "Checks out. Nothing left to flag.",
  "Nice, this holds up. Nothing more from me.",
  "Solid work. I've got no notes.",
  "Yep, that covers it. All good.",
  "Looks right to me — ship it.",
  "Clean pass. Nothing to add here.",
  "That does the job. No complaints.",
  "Good to go, no issues found.",
  "This holds together. All clear.",
] as const;

function stableIndex(seed: string, modulo: number): number {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % modulo;
}

function allClearCopy(seed: string | undefined, fallbackId: number): string {
  const index = seed
    ? stableIndex(seed, ALL_CLEAR_VARIATIONS.length)
    : fallbackId % ALL_CLEAR_VARIATIONS.length;
  return ALL_CLEAR_VARIATIONS[index];
}

// BLACK_CIRCLE — ⏺ on mac (matches the TUI figure).

/**
 * A GG Coder reply. While it streams, its text comes from the live-text store
 * (`useLiveText`), so new chunks re-render this row alone, not the App.
 */
function AssistantReply({
  id,
  text: stored,
  at,
  worked,
  onGrow,
}: {
  id: number;
  text: string;
  /** When the reply arrived; shown on hover under its last text. */
  at?: number;
  /** The turn's "Worked for …", under its final reply and above its time. */
  worked?: string;
  onGrow?: () => void;
}): React.ReactElement {
  const { text: raw, streaming } = useLiveText(id, stored);
  // An older goal chat's spoken line (`[ken:face] …`) never shows, not even
  // half-streamed (see goal-ken-talk).
  const text = streaming ? hidePartialKenLine(raw) : stripKenLine(raw);
  // Split out [DONE:n] plan-step markers so each renders as a "✓ Step n"
  // completion row instead of leaking the raw marker into the prose.
  const segments = hasDoneMarker(text)
    ? segmentDoneMarkers(text)
    : [{ kind: "text" as const, text }];
  // Step rows that arrive mid-stream dissolve in; ones already in the reply
  // when it mounted (restored history) don't.
  const [mountedSegments] = useState(segments.length);
  let lastText = -1;
  segments.forEach((seg, i) => {
    if (seg.kind === "text") lastText = i;
  });
  // A finished reply that ends in step rows keeps them inside its last block,
  // above its time: the time closes the reply, never sits between its parts.
  const foldTail = !streaming && lastText >= 0;
  const stepRow = (stepNum: number, i: number, enter: boolean): React.ReactElement => (
    <div key={i} className={`plan-step-done${enter ? " dissolve-in" : ""}`}>
      <span className="g plan-step-check" aria-hidden="true">
        <Icon name="check" />
      </span>
      <span className="plan-step-label">{`Step ${stepNum} completed`}</span>
    </div>
  );
  return (
    <>
      {segments.map((seg, i) => {
        if (seg.kind === "done")
          return foldTail && i > lastText ? null : stepRow(seg.stepNum, i, i >= mountedSegments);
        return (
          <div key={i} data-row-id={id} className="assistant-msg">
            <div className="assistant-text">
              <StreamingMarkdown text={seg.text} streaming={streaming} onGrow={onGrow} />
              {foldTail &&
                i === lastText &&
                segments
                  .slice(i + 1)
                  .map((tail, j) =>
                    tail.kind === "done" ? stepRow(tail.stepNum, i + 1 + j, false) : null,
                  )}
              {worked !== undefined && i === lastText && (
                <div className="turn-worked">{worked}</div>
              )}
              {at !== undefined && i === lastText && <MessageTime at={at} />}
            </div>
          </div>
        );
      })}
    </>
  );
}

const GREY_CRITTER: PlayFace["critter"] = {
  body: "wide",
  ears: "cat",
  eyes: "normal",
  tint: "grey",
};

/**
 * Another agent's message in a Play thread (a coder's reply to the captain), laid out
 * like an openbot channel member: its name in its colour above the first bubble of a run
 * with the time beside it on hover (a continuing bubble has no name, so its time sits
 * under it). No face beside the bubble: the working line under the chat carries it.
 */
function PlayAgentRow({
  face,
  continues,
  at,
  children,
}: {
  face: PlayFace;
  continues: boolean;
  at?: number;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <div
      className="play-msg"
      data-continues={continues || undefined}
      style={{ "--play-author": `var(--play-${face.critter.tint})` } as React.CSSProperties}
    >
      {!continues && (
        <div className="play-msg-name">
          <span className="trunc">{face.name}</span>
          {at !== undefined && <MessageTime at={at} />}
        </div>
      )}
      <div className="play-msg-body">{children}</div>
      {continues && at !== undefined && (
        <div className="play-msg-foot">
          <MessageTime at={at} />
        </div>
      )}
    </div>
  );
}

/**
 * A message someone else sent into this thread (a job, a notice, a coder's reply),
 * as openbot's ChatActionMarker but only its line: "Message from [face] Kapitan 10:30".
 * What was sent stays out of the thread; a reply links to the coder's work instead.
 */
function PlayFromMark({
  kind,
  face,
  at,
  onOpenWork,
}: {
  kind: "message" | "reply";
  face: PlayFace;
  at?: number;
  /** A reply's coder session: an Open work link on the mark. */
  onOpenWork?: () => void;
}): React.ReactElement {
  return (
    <div className="play-from">
      <div className="play-from-mark">
        <span>{kind === "reply" ? "Reply from" : "Message from"}</span>
        <span className="play-from-who">
          <DotCritter critter={face.critter} size={16} fill />
          <b>{face.name}</b>
        </span>
        {at !== undefined && <MessageTime at={at} />}
        {onOpenWork && (
          <button type="button" className="play-work-link" data-dust="" onClick={onOpenWork}>
            <Icon name="window" size={14} />
            Open work
          </button>
        )}
      </div>
    </div>
  );
}

/** Ken's mark and name on their own row above his reply (the mark walks while he types). */
function KenByline({ talking = false }: { talking?: boolean }): React.ReactElement {
  return (
    <div className="ken-byline">
      <CritterMark critter={KEN_CRITTER} size={18} walking={talking} />
      <span className="ken-byline-name">Ken</span>
    </div>
  );
}

/**
 * Ken Kai's reply: his byline (face and name) on its own row above the text.
 * The Markdown component special-cases ```prompt fences into a "Send to GG
 * Coder" button. Streams through the live-text store like `AssistantReply`.
 */
function KenReply({
  id,
  text: stored,
  talking,
  onGrow,
}: {
  id: number;
  text: string;
  talking: boolean;
  onGrow?: () => void;
}): React.ReactElement {
  const { text, streaming } = useLiveText(id, stored);
  return (
    <div className="assistant-msg ken-msg" data-talking={talking || undefined}>
      <KenByline talking={talking} />
      <div className="assistant-text">
        <StreamingMarkdown text={text} streaming={streaming} onGrow={onGrow} />
      </div>
    </div>
  );
}

function KenThread({
  source,
  items,
  onGrow,
}: {
  source: NextStepsSource;
  items: Item[];
  onGrow?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [status, setStatus] = useState<"sending" | "failed">();
  const root = useRef<HTMLDivElement>(null);
  const capture = useAnimatedHeight(root, open);
  return (
    <div ref={root} className="ken-thread">
      <button
        type="button"
        className="key key-sm"
        aria-expanded={open}
        onClick={() => {
          capture();
          setOpen(!open);
        }}
      >
        {items.length ? `Ken (${items.filter((i) => i.kind === "user").length})` : "Ask Ken"}
      </button>
      {open && (
        <section aria-label="Ask Ken about this reply">
          {items.map((i) =>
            i.kind === "ken" ? (
              <KenReply key={i.id} id={i.id} text={i.text} talking={false} onGrow={onGrow} />
            ) : i.kind === "user" ? (
              <p key={i.id}>{i.text}</p>
            ) : null,
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!text.trim() || status === "sending") return;
              setStatus("sending");
              void sendKenPrompt(text.trim(), source).then(
                () => {
                  setText("");
                  setStatus(undefined);
                },
                () => setStatus("failed"),
              );
            }}
          >
            <input
              aria-label="Question for Ken"
              maxLength={4000}
              value={text}
              disabled={status === "sending"}
              onChange={(e) => setText(e.target.value)}
              placeholder="Ask about this reply…"
            />
            <button className="key key-sm" disabled={!text.trim() || status === "sending"}>
              Ask Ken
            </button>
          </form>
          {status === "failed" && (
            <p role="alert">
              Couldn’t ask Ken. Wait for his current reply or reopen the conversation.
            </p>
          )}
        </section>
      )}
    </div>
  );
}

// ── Row renderers ──────────────────────────────────────────
// Memoized per row. While a reply streams, its text grows in the live-text
// store (live-text.ts) and only that row re-renders, via `useLiveText`; `items`
// changes when rows are added, finished or removed. Those updates keep the SAME
// object reference for every untouched row, and `onContentGrow` is a stable
// useCallback, so a default shallow `memo` re-renders only the rows whose
// `item` actually changed and the rest bail out.
export const TranscriptRow = memo(function TranscriptRow({
  item,
  onNextSteps,
  kenThread,
  view,
  animateIn = false,
  consumeEntrance,
  kenTalking = false,
  errorActive = false,
  errorModelPicker,
  onContentGrow,
  queueId,
  queueNext = false,
  queueModel,
  queueError,
  queueActions,
  shellActions,
  prAnswer,
  branchActions,
  running,
  onTurnReview,
  onPrShip,
  onPrRequestChanges,
  planOutcome,
  timeMarkerLong,
  timeMarkerShort,
  replyTime = false,
  replyAt,
  worked,
  playContinues = false,
}: {
  item: Item;
  view: { readonly visible: boolean };
  onNextSteps?: (source: NextStepsSource) => void;
  kenThread?: Item[];
  /** Live rows keep their wrapper, but consume entrance eligibility once. */
  animateIn?: boolean;
  consumeEntrance: (id: number) => boolean;
  /** This is the Ken reply currently streaming in, so his face talks. */
  kenTalking?: boolean;
  errorActive?: boolean;
  errorModelPicker?: React.ReactNode;
  onContentGrow?: () => void;
  queueId?: string;
  /** That queued message waits for the next turn instead of steering this one. */
  queueNext?: boolean;
  queueModel?: string;
  queueError?: string;
  queueActions?: QueueActions;
  shellActions?: ShellActions;
  prAnswer?: PrReply;
  branchActions?: React.ReactElement | null;
  running?: boolean;
  onTurnReview?: (runId: string) => void;
  onPrShip?: (pr: PrRef) => void;
  onPrRequestChanges?: (pr: PrRef) => void;
  /** For a plan row: what the user did with that plan, once decided. */
  planOutcome?: PlanDecision;
  /** For a user row: the time marker's words above it, when one is due (strings keep the memo). */
  timeMarkerLong?: string;
  timeMarkerShort?: string;
  /** For a reply: it ends its turn, so it shows its time. */
  replyTime?: boolean;
  /** That time, for a tool block that ends the turn after the reply. */
  replyAt?: number;
  /** For a turn's final reply: "Worked for …". */
  worked?: string;
  /** In Play: the row above is by the same author, so this one skips the face and name. */
  playContinues?: boolean;
}): React.ReactElement | null {
  const entranceRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!view.visible || !animateIn) return;
    const el = entranceRef.current;
    if (!consumeEntrance(item.id)) {
      // Also covers rows first mounted while Activity was hidden: their word
      // effects have no earlier cleanup from which to recognize a reactivation.
      for (const word of el?.querySelectorAll(".md-word") ?? []) {
        for (const animation of word.getAnimations?.({ subtree: true }) ?? []) animation.cancel();
      }
      return;
    }
    if (el) return enterTranscriptRow(el);
  }, [animateIn, consumeEntrance, item.id, view]);
  const content = (
    <TranscriptRowBody
      item={item}
      kenTalking={kenTalking}
      errorActive={errorActive}
      errorModelPicker={errorModelPicker}
      onContentGrow={onContentGrow}
      queueId={queueId}
      queueNext={queueNext}
      queueModel={queueModel}
      queueError={queueError}
      queueActions={queueActions}
      shellActions={shellActions}
      prAnswer={prAnswer}
      branchActions={branchActions}
      running={running}
      onTurnReview={onTurnReview}
      onPrShip={onPrShip}
      onPrRequestChanges={onPrRequestChanges}
      animateIn={animateIn}
      planOutcome={planOutcome}
      replyTime={replyTime}
      replyAt={replyAt}
      worked={worked}
      playContinues={playContinues}
      timeMarker={
        timeMarkerLong !== undefined
          ? { long: timeMarkerLong, short: timeMarkerShort ?? timeMarkerLong }
          : undefined
      }
    />
  );
  const source = item.kind === "assistant" ? item.completedReply : undefined;
  const row =
    source && onNextSteps ? (
      <>
        {content}
        <div className="reply-actions">
          {kenThread && <ShareReviewButton source={{ ...source, scope: "turn" }} />}
          {kenThread && (
            <KenThread
              key={source.runId}
              source={source}
              items={kenThread}
              onGrow={onContentGrow}
            />
          )}
          {item.kind === "assistant" &&
            item.text.trim().length >= 160 &&
            item.text.length <= 24000 && (
              <button type="button" className="key key-sm" onClick={() => onNextSteps(source)}>
                Next steps
              </button>
            )}
        </div>
      </>
    ) : (
      content
    );
  const [wrapped] = useState(animateIn);
  if (!wrapped) return row;
  // Keep a stable direct child for transcript anchoring after playback ends.
  return (
    <div ref={entranceRef} data-row-id={item.id} data-kind={item.kind}>
      {row}
    </div>
  );
});

/** "Switched from Opus 5.5 to Sol 6.2": a quiet divider where the model changed. */
function ModelSwitchLine({ from, to }: { from: string; to: string }): React.ReactElement {
  const models = useContext(ModelNamesContext);
  return (
    <div className="model-switch-line" role="note">
      <span>
        Switched from {modelShortName(models, from)} to {modelShortName(models, to)}
      </span>
    </div>
  );
}

/** What a queued bubble's buttons do with its sidecar queue entry. */
export interface QueueActions {
  chooseModel: (id: string) => void;
  update: (id: string, edit: QueuedNextEdit) => Promise<boolean>;
  cancel: (id: string) => void;
  setMode: (id: string, mode: "steer" | "next") => void;
  sendNow: (id: string) => void;
  /** Take it off the queue and put its text back in the draft. */
  edit: (id: string, text: string) => void;
}

type UserItem = Extract<Item, { kind: "user" }>;

function queueClass(item: UserItem): string {
  return item.queued ? " queued" : item.promoted ? " promoted" : "";
}

function NextTurnTag({
  item,
  id,
  model,
  error,
  actions,
}: {
  item: UserItem;
  id?: string;
  model?: string;
  error?: string;
  actions?: QueueActions;
}): React.ReactElement {
  const models = useContext(ModelNamesContext);
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const hasMedia = !!(item.images?.length || item.attachments?.length);
  const save = async () => {
    if (!actions || !id || draft === null || saving) return;
    setSaving(true);
    const text = appendSkills(
      appendReferencedFiles(draft.trim(), item.files ?? []),
      item.skills ?? [],
    );
    if (await actions.update(id, { text })) setDraft(null);
    setSaving(false);
  };
  return (
    <div className="next-turn-tag">
      <span>{error ? "Paused" : "next turn"}</span>
      {model && <strong>{modelShortName(models, model)}</strong>}
      {error && <span role="alert">{error}</span>}
      {actions && id && (
        <>
          {error && (
            <button
              type="button"
              className="queued-action"
              onClick={() => void actions.update(id, {})}
            >
              Retry
            </button>
          )}
          <button type="button" className="queued-action" onClick={() => actions.chooseModel(id)}>
            {model ? "Change model" : "Choose model"}
          </button>
          {!model && !error && (
            <button
              type="button"
              className="queued-action"
              onClick={() => actions.setMode(id, "steer")}
            >
              Steer
            </button>
          )}
          <button
            type="button"
            className="queued-action"
            onClick={() => {
              if (
                !model &&
                !error &&
                !hasMedia &&
                !item.files?.length &&
                !item.skills?.length &&
                !item.pendingNext
              )
                actions.edit(id, item.text);
              else setDraft(item.text);
            }}
          >
            Edit
          </button>
          <button
            type="button"
            className="queued-cancel"
            aria-label="Cancel queued message"
            title="Cancel this queued message"
            onClick={() => actions.cancel(id)}
          >
            <Icon name="close" />
          </button>
          {draft !== null && (
            <Modal title="Edit queued message" onClose={() => setDraft(null)}>
              <TextArea
                aria-label="Queued message"
                autoFocus
                rows={5}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
              />
              <div className="deck-prow">
                <span className="deck-spacer" />
                <button type="button" className="key key-sm" onClick={() => setDraft(null)}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="key key-sm"
                  disabled={saving || (!draft.trim() && !hasMedia)}
                  onClick={() => void save()}
                >
                  {error ? "Save and retry" : "Save"}
                </button>
              </div>
            </Modal>
          )}
        </>
      )}
    </div>
  );
}

function queueTag(
  item: UserItem,
  queue: { id: string | undefined; actions: QueueActions | undefined },
): React.ReactElement | null {
  // Keep the tag mounted through promotion so it can fade out.
  if (!item.queued && !item.promoted) return null;
  const queueId = queue.id;
  const actions = item.queued && queueId !== undefined ? queue.actions : undefined;
  // The draft holds text only, so a message with files can't go back into it.
  const editable =
    !item.images?.length &&
    !item.attachments?.length &&
    !item.files?.length &&
    !item.skills?.length;
  return (
    <span className="queued-tag" aria-hidden={item.promoted}>
      <span className="queued-pill" title="Goes to the agent at its next step">
        queued
      </span>
      {actions && queueId !== undefined && (
        <>
          <span className="queued-actions">
            <button
              type="button"
              className="queued-action"
              title="Stop the agent and send this now"
              onClick={() => actions.sendNow(queueId)}
            >
              Send now
            </button>
            <button
              type="button"
              className="queued-action"
              title="Hold this until the agent finishes, then send it as its own turn"
              onClick={() => actions.setMode(queueId, "next")}
            >
              Send next
            </button>
            {editable && (
              <button
                type="button"
                className="queued-action"
                title="Take this off the queue and put it back in the message box"
                onClick={() => actions.edit(queueId, item.text)}
              >
                Edit
              </button>
            )}
          </span>
          <button
            type="button"
            className="queued-cancel"
            title="Cancel this queued message"
            aria-label="Cancel queued message"
            onClick={() => actions.cancel(queueId)}
          >
            <Icon name="close" />
          </button>
        </>
      )}
    </span>
  );
}

/** The user's bubble: a command chip, Ken's "Sent to GG Coder", or the message. */
function userBubble(
  item: UserItem,
  tag: React.ReactNode,
  skin: PlaySkin | null,
  promptId?: number,
): React.ReactElement {
  if (item.kenSent) {
    // Sent from a Ken "Send to GG Coder" button: show a shimmering "Sent to GG
    // Coder" in Ken's color (like a slash command shows `/name`), not the
    // full prompt body. The full body still went to GG Coder.
    return (
      <div
        data-row-id={item.id}
        data-prompt-id={promptId}
        className="user-msg command labelled user-ken-sent"
      >
        <span className="command-shimmer" style={{ color: theme.ken }}>
          Sent to GG Coder
        </span>
      </div>
    );
  }
  if (item.command) {
    // Workflow command: show just the short `/name` (or a friendly `label`
    // phrase) with a highlight + shimmer sweep. The full expanded prompt
    // was sent to the agent. Labels read as prose, so drop the mono font.
    return (
      <div
        data-row-id={item.id}
        data-prompt-id={promptId}
        className={`user-msg command${item.label ? " labelled" : ""}`}
      >
        <span className="command-shimmer" style={{ color: theme.commandColor }}>
          {item.label ?? item.text}
        </span>
      </div>
    );
  }
  return (
    <div
      data-row-id={item.id}
      data-prompt-id={promptId}
      className={`user-msg${queueClass(item)}${item.ken ? " user-ken" : ""}${skin ? " play-bubble" : ""}`}
      // In Play your bubble takes the tint of the agent you're talking to.
      style={
        skin ? ({ "--play-tint": `var(--play-${skin.tint})` } as React.CSSProperties) : undefined
      }
    >
      {tag}
      {item.enhancements && item.enhancements.some((s) => s.kind === "term") ? (
        <EnhancedSegments segments={item.enhancements} />
      ) : (
        item.text
      )}
      {((item.attachments && item.attachments.length > 0) ||
        (item.files && item.files.length > 0) ||
        (item.skills && item.skills.length > 0)) && (
        <div className="user-files-row">
          {item.attachments?.map((a, i) => (
            <span key={`attachment-${i}`} className="user-file-chip" title={a.name}>
              <FileIcon name={a.name} />
              <span>{a.name}</span>
            </span>
          ))}
          {item.files?.map((p) => (
            <span key={p} className="user-file-chip" title={p}>
              <FileIcon name={p} />
              <span>{p}</span>
            </span>
          ))}
          {item.skills?.map((name) => (
            <span key={`skill-${name}`} className="user-file-chip" title={`Skill: ${name}`}>
              <Icon name="skill" />
              <span>{name}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function TranscriptRowBody({
  item,
  kenTalking = false,
  errorActive = false,
  errorModelPicker,
  onContentGrow,
  queueId,
  queueNext = false,
  queueModel,
  queueError,
  queueActions,
  shellActions,
  prAnswer,
  branchActions,
  running,
  onTurnReview,
  onPrShip,
  onPrRequestChanges,
  animateIn = false,
  planOutcome,
  timeMarker,
  replyTime,
  replyAt,
  worked,
  playContinues = false,
}: {
  item: Item;
  /** This is the Ken reply currently streaming in, so his face talks. */
  kenTalking?: boolean;
  errorActive?: boolean;
  errorModelPicker?: React.ReactNode;
  onContentGrow?: () => void;
  /** The sidecar queue entry this queued bubble is, while it can still be changed. */
  queueId?: string;
  queueNext?: boolean;
  queueModel?: string;
  queueError?: string;
  queueActions?: QueueActions;
  /** Run, cancel or stop the user's own `!` commands. */
  shellActions?: ShellActions;
  /** A PR card's answer, read from the user's later replies. */
  prAnswer?: PrReply;
  branchActions?: React.ReactElement | null;
  /** A run is going (a PR card re-reads GitHub when it ends). */
  running?: boolean;
  onTurnReview?: (runId: string) => void;
  onPrShip?: (pr: PrRef) => void;
  onPrRequestChanges?: (pr: PrRef) => void;
  /** A row that just arrived (plays its entrance). */
  animateIn?: boolean;
  planOutcome?: PlanDecision;
  timeMarker?: TimeLabel;
  replyTime?: boolean;
  replyAt?: number;
  worked?: string;
  playContinues?: boolean;
}): React.ReactElement | null {
  const skin = usePlaySkin();
  switch (item.kind) {
    case "user": {
      // A job or notice someone sent, or a coder's reply to the captain: its sender, then the text.
      if (item.play) {
        const { from, kind, project, sessionPath } = item.play;
        const face = { name: from, critter: skin?.faces[from] ?? GREY_CRITTER };
        const openCoder = skin?.onOpenCoder;
        return (
          <PlayFromMark
            kind={kind}
            face={face}
            at={item.at}
            {...(kind === "reply" && project && sessionPath && openCoder
              ? { onOpenWork: () => openCoder(project, sessionPath) }
              : {})}
          />
        );
      }
      const images = !item.kenSent && item.images?.length ? item.images : null;
      // Sent images sit above the bubble, on their own, like the composer's tiles.
      const hasBody =
        !images ||
        item.text.trim() !== "" ||
        (item.attachments?.length ?? 0) > 0 ||
        (item.files?.length ?? 0) > 0 ||
        (item.skills?.length ?? 0) > 0;
      // Anchor the controls above the first visible content, never between a photo and its caption.
      const next =
        item.queued && (queueNext || queueModel || queueError || (!queueId && item.pendingNext));
      const tag = next ? null : queueTag(item, { id: queueId, actions: queueActions });
      const promptId = promptLabel(item) ? item.id : undefined;
      const bare = !next && !images && item.at === undefined && !timeMarker;
      const bubble = hasBody
        ? userBubble(item, images ? null : tag, skin, bare ? promptId : undefined)
        : null;
      if (bare) return bubble;
      const previews = images && (
        <div className={`user-img-row${queueClass(item)}`}>
          {tag}
          {images.map((src, i) => (
            <button
              key={i}
              type="button"
              className="user-img-open"
              aria-label="Open attached image"
              title="Open image"
              onClick={(e) => openImage(src, e.currentTarget)}
            >
              <img
                className="user-img"
                src={src}
                alt=""
                onLoad={onContentGrow}
                {...reservedImageProps(src)}
              />
            </button>
          ))}
        </div>
      );
      const last = bubble ?? previews;
      return (
        <div className="user-turn" data-row-id={item.id} data-prompt-id={promptId}>
          {timeMarker && (
            <TimeMarker long={timeMarker.long} short={timeMarker.short} animateIn={animateIn} />
          )}
          {next && (
            <NextTurnTag
              key={queueId}
              item={item}
              id={queueId}
              model={queueModel}
              error={queueError}
              actions={queueActions}
            />
          )}
          {bubble && previews}
          {item.at !== undefined ? (
            <div className="user-line">
              <MessageTime at={item.at} />
              {last}
            </div>
          ) : (
            last
          )}
        </div>
      );
    }
    case "assistant":
      // In a channel the Lead is one speaker of several: its face and name, like a member's.
      if (skin?.channel)
        return (
          <PlayAgentRow face={skin.agent} continues={playContinues} at={item.at}>
            <AssistantReply id={item.id} text={item.text} worked={worked} onGrow={onContentGrow} />
          </PlayAgentRow>
        );
      // In Play the thread's own agent speaks in plain bubbles, like an openbot DM.
      if (skin)
        return (
          <div className="play-own">
            <AssistantReply id={item.id} text={item.text} worked={worked} onGrow={onContentGrow} />
            {replyTime && item.at !== undefined && (
              <div className="play-msg-foot">
                <MessageTime at={item.at} />
              </div>
            )}
          </div>
        );
      return (
        <AssistantReply
          id={item.id}
          text={item.text}
          at={replyTime ? item.at : undefined}
          worked={worked}
          onGrow={onContentGrow}
        />
      );
    case "ken":
      return <KenReply id={item.id} text={item.text} talking={kenTalking} onGrow={onContentGrow} />;
    case "autopilot": {
      // Autopilot Ken's verdict, rendered like a normal @Ken reply (his face +
      // teal-framed text) rather than its own marker style. The text is his verdict as
      // prose: for a PROMPT he shows what he sent GG Coder back to do; the
      // terminal verdicts read as short Ken one-liners. `done` rotates through
      // several casual Ken lines (picked deterministically off the item's
      // stable id, so it never flickers on re-render) instead of always
      // repeating the exact same sentence turn after turn.
      const copy: Record<Extract<Item, { kind: "autopilot" }>["phase"], string> = {
        prompted: item.body?.trim()
          ? `Sending GG Coder back in:\n\n${item.body.trim()}`
          : "Sending GG Coder back in for another pass.",
        done: [allClearCopy(item.copySeed, item.id), item.reason?.trim()]
          .filter(Boolean)
          .join("\n\n"),
        human: item.reason?.trim() ? item.reason.trim() : "Need you to weigh in on this one.",
        capped: "Paused autopilot after 3 rounds. Take a look before I keep going.",
        plan_approved: [
          "Plan looks solid. Approved it — implementation is underway.",
          item.reason?.trim(),
        ]
          .filter(Boolean)
          .join("\n\n"),
      };
      return (
        <div className="assistant-msg ken-msg">
          <KenByline />
          <div className="assistant-text">
            <Markdown>{copy[item.phase]}</Markdown>
          </div>
        </div>
      );
    }
    case "model_switch":
      return <ModelSwitchLine from={item.from} to={item.to} />;
    case "info":
      return (
        <div className="line info" style={{ color: theme.textDim }}>
          {item.text}
        </div>
      );
    case "error":
      return (
        <ChatErrorNotice
          error={item}
          active={errorActive}
          modelPicker={errorModelPicker}
          onContentGrow={onContentGrow}
        />
      );
    case "hook":
      return (
        <HookNotice
          hook={item.hook}
          variantKey={`hook-${item.id}`}
          verificationReason={item.verificationReason}
        />
      );
    case "images":
      return (
        <div className="img-grid">
          {item.images.map((img, i) => {
            const path = img.path;
            return (
              <ImageCard
                key={path ?? i}
                src={img.src}
                alt={path ?? "image"}
                path={path}
                // Tool images arrive as small previews; open the file itself.
                original={path}
                caption={path ? basename(path) : undefined}
                title={path}
                onLoad={onContentGrow}
              />
            );
          })}
        </div>
      );
    case "videos":
      return (
        <div className="img-grid">
          {item.videos.map((v) => (
            <VideoCard key={v.path} video={v} onLoad={onContentGrow} />
          ))}
        </div>
      );
    case "proof":
      return <ProofCard proof={item.proof} onGrow={onContentGrow} />;
    case "generating_image":
      return (
        <div className="img-grid">
          <ImageGenCard prompt={item.prompt} gif={item.gif} startedAt={item.startedAt} />
        </div>
      );
    case "plan":
      return <PlanModeLogo reason={item.reason} fresh={animateIn} outcome={planOutcome} />;
    case "plan_decision":
      return <PlanDecisionNotice decision={item.decision} variantKey={String(item.id)} />;
    case "ask":
      return (
        <AskBand
          prompt={item.prompt}
          answers={item.answers}
          sent={item.sent}
          answeredLive={item.answeredLive}
          cancelled={item.cancelled}
          answeredBy={item.answeredBy}
        />
      );
    case "task":
      return (
        <div className="line task-row">
          <span style={{ color: theme.textMuted }}>{"Task: "}</span>
          <span style={{ color: theme.text, fontWeight: 600 }}>{item.title}</span>
        </div>
      );
    case "subagent_group":
      return <SubAgentFeed agents={item.agents} aborted={item.aborted} />;
    case "tools":
      return (
        <ToolActivity
          item={item}
          onGrow={onContentGrow}
          at={replyTime ? replyAt : undefined}
          turnEnd={replyTime}
        />
      );
    case "shell":
      return <ShellBlock item={item} actions={shellActions} onGrow={onContentGrow} />;
    case "turn_review":
      return (
        <button
          className="key key-sm"
          type="button"
          disabled={!onTurnReview}
          onClick={() => onTurnReview?.(item.turn.runId)}
          title={
            item.turn.omitted ||
            (item.turn.uncertain ? "May include concurrent changes" : "Review this turn")
          }
        >
          <Icon name="diff" size={13} />{" "}
          {item.turn.count
            ? `Review ${item.turn.count} file${item.turn.count === 1 ? "" : "s"}`
            : "Incomplete review"}
        </button>
      );
    case "pr_card":
      return (
        <PrCard
          pr={item.pr}
          answer={prAnswer}
          at={replyAt}
          branchActions={branchActions}
          after={item.after}
          running={running ?? false}
          onShip={(pr) => onPrShip?.(pr)}
          onRequestChanges={(pr) => onPrRequestChanges?.(pr)}
        />
      );
    case "security":
      return (
        <SecurityNotice
          rule={item.rule}
          target={item.target}
          count={item.count}
          variantKey={String(item.id)}
        />
      );
    case "compaction":
      return (
        <CompactionNotice
          status={item.status}
          variantKey={`compaction-${item.id}`}
          originalCount={item.originalCount}
          newCount={item.newCount}
        />
      );
    default:
      return null;
  }
}
