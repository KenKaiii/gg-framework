import { memo, useMemo, type ComponentProps, type RefObject } from "react";
import type { NextStepsSource, PrRef, QueuedMessage } from "./agent";
import { ModelSelect } from "./ModelSelect";
import { planOutcomes } from "./plan-outcome";
import { prCardAnswers } from "./pr-card";
import { queueIdsForBubbles } from "./queued-bubble";
import { useTimeMarkers } from "./TimeMarker";
import { workedLines } from "./time-marker";
import type { Item } from "./transcript-item";
import { TranscriptRow, type QueueActions } from "./TranscriptRow";
import type { ShellActions } from "./useShellRuns";

const chatView = { visible: true };
const historyEntrance = () => false;

// Older cards only recorded the run association for answers to a previous card.
function sharesReplyTime(item: Item | undefined): boolean {
  return item?.kind === "pr_card" && Boolean(item.afterReply || item.after);
}

interface Props {
  items: readonly Item[];
  partial: boolean;
  mountedItems: readonly Item[];
  liveFromId: number;
  consumeEntrance: (id: number) => boolean;
  talkingKenId: number | null;
  finalReplyTimes: ReadonlyMap<number, number | undefined>;
  playHidden: ReadonlySet<number>;
  playRuns: ReadonlySet<number>;
  currentErrorId: number | null;
  errorPicker: ComponentProps<typeof ModelSelect> | undefined;
  onContentGrow: () => void;
  queuedMessages: readonly QueuedMessage[];
  queueActions: QueueActions;
  shellActions: ShellActions;
  running: boolean;
  mergedRowId?: number;
  branchActions?: React.ReactElement | null;
  replyConversation?: string;
  replyPending: boolean;
  onAskKen?: (source: NextStepsSource) => void;
  onTurnReview?: (runId: string) => void;
  shipPr: (pr: PrRef) => void;
  requestPrChanges: (pr: PrRef) => void;
  firstNewId: number | null;
  newMarkerRef: RefObject<HTMLDivElement | null>;
}

// Live text reaches each row directly; draft edits needn't rebuild the list.
export const TranscriptRows = memo(function TranscriptRows({
  items,
  partial,
  mountedItems,
  liveFromId,
  consumeEntrance,
  talkingKenId,
  finalReplyTimes,
  playHidden,
  playRuns,
  currentErrorId,
  errorPicker,
  onContentGrow,
  queuedMessages,
  queueActions,
  shellActions,
  running,
  mergedRowId,
  branchActions,
  onTurnReview,
  replyConversation,
  replyPending,
  onAskKen,
  shipPr,
  requestPrChanges,
  firstNewId,
  newMarkerRef,
}: Props) {
  // Only fold a review into its own mounted reply; a partial or failed turn can stand alone.
  const reviews = useMemo(() => {
    const replies = new Set<string>();
    const paired = new Map<string, Extract<Item, { kind: "turn_review" }>>();
    if (!replyConversation) return paired;
    for (const it of mountedItems) {
      if (playHidden.has(it.id)) continue;
      if (it.kind === "assistant" && it.completedReply?.conversationId === replyConversation)
        replies.add(it.completedReply.runId);
      if (
        it.kind === "turn_review" &&
        it.turn.conversationId === replyConversation &&
        replies.has(it.turn.runId)
      )
        paired.set(it.turn.runId, it);
    }
    return paired;
  }, [mountedItems, replyConversation, playHidden]);
  const planOutcomeById = useMemo(() => planOutcomes(items), [items]);
  const timeMarkerById = useTimeMarkers(items, partial);
  const workedById = useMemo(() => workedLines(items, finalReplyTimes), [items, finalReplyTimes]);
  const prAnswerById = useMemo(() => prCardAnswers(items), [items]);
  const queuedBubbleIds = useMemo(
    () => queueIdsForBubbles(items, queuedMessages),
    [items, queuedMessages],
  );

  return mountedItems.flatMap((it, index) => {
    const rows = [];
    // Keep one flat keyed list so moving the marker never remounts a row.
    if (it.id === firstNewId) {
      rows.push(
        <div
          key="new-marker"
          ref={newMarkerRef}
          className="transcript-new-marker"
          aria-hidden="true"
        />,
      );
    }
    if (playHidden.has(it.id)) return rows;
    if (it.kind === "turn_review" && reviews.get(it.turn.runId) === it) return rows;
    const reply =
      it.kind === "assistant" && it.completedReply?.conversationId === replyConversation
        ? it.completedReply
        : undefined;
    const review = reply ? reviews.get(reply.runId)?.turn : undefined;
    // Keep the command in turn history, not as a second visible copy of the button.
    if (it.kind === "user" && it.prAnswer?.answer === "ship" && !it.queued) return rows;
    // The PR takes the hover time, but a final tool block still owns its summary.
    const beforePr = sharesReplyTime(mountedItems[index + 1]);
    const previous = mountedItems[index - 1];
    const time = timeMarkerById.get(it.id);
    const queued = queuedBubbleIds.get(it.id);
    rows.push(
      <TranscriptRow
        key={it.id}
        reply={reply}
        replyPending={!!reply && replyPending}
        onAskKen={reply ? onAskKen : undefined}
        review={review}
        onTurnReview={it.kind === "turn_review" || review ? onTurnReview : undefined}
        item={it}
        view={chatView}
        animateIn={it.id >= liveFromId}
        consumeEntrance={it.id >= liveFromId ? consumeEntrance : historyEntrance}
        kenTalking={it.id === talkingKenId}
        planOutcome={it.kind === "plan" ? planOutcomeById.get(it.id) : undefined}
        timeMarkerLong={time?.long}
        timeMarkerShort={time?.short}
        replyTime={finalReplyTimes.has(it.id) && (!beforePr || it.kind === "tools")}
        replyAt={
          sharesReplyTime(it) && previous
            ? finalReplyTimes.get(previous.id)
            : beforePr
              ? undefined
              : finalReplyTimes.get(it.id)
        }
        worked={workedById.get(it.id)}
        playContinues={playRuns.has(it.id)}
        errorActive={it.id === currentErrorId}
        errorModelPicker={
          it.kind === "error" && it.id === currentErrorId && errorPicker ? (
            <ModelSelect {...errorPicker} />
          ) : undefined
        }
        onContentGrow={onContentGrow}
        queueId={queued?.id}
        queueNext={queued?.next}
        queueModel={queued?.model}
        queueError={queued?.modelError}
        queueActions={queueActions}
        shellActions={shellActions}
        {...(it.kind === "pr_card"
          ? {
              prAnswer: prAnswerById.get(it.id),
              branchActions: it.id === mergedRowId ? branchActions : undefined,
              running,
              onPrShip: shipPr,
              onPrRequestChanges: requestPrChanges,
            }
          : {})}
      />,
    );
    return rows;
  });
});
