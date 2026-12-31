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

// Older cards only recorded the run association for answers to a previous card.
function sharesReplyTime(item: Item | undefined): boolean {
  return item?.kind === "pr_card" && Boolean(item.afterReply || item.after);
}

interface Props {
  items: readonly Item[];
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
  nextConversation?: string;
  onNextSteps?: (source: NextStepsSource) => void;
  onTurnReview?: (runId: string) => void;
  shipPr: (pr: PrRef) => void;
  requestPrChanges: (pr: PrRef) => void;
  firstNewId: number | null;
  newMarkerRef: RefObject<HTMLDivElement | null>;
}

// Live text reaches each row directly; draft edits needn't rebuild the list.
export const TranscriptRows = memo(function TranscriptRows({
  items,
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
  nextConversation,
  onNextSteps,
  shipPr,
  requestPrChanges,
  firstNewId,
  newMarkerRef,
}: Props) {
  const threads = useMemo(() => {
    const map = new Map<string, Item[]>();
    for (const it of items)
      if (
        it.kind === "assistant" &&
        it.completedReply &&
        it.completedReply.conversationId === nextConversation
      )
        map.set(it.completedReply.runId, []);
    for (const it of items)
      if (
        (it.kind === "ken" || it.kind === "user") &&
        it.kenSource &&
        it.kenSource.conversationId === nextConversation
      )
        map.get(it.kenSource.runId)?.push(it);
    return map;
  }, [items, nextConversation]);
  const planOutcomeById = useMemo(() => planOutcomes(items), [items]);
  const timeMarkerById = useTimeMarkers(items);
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
    if (
      (it.kind === "ken" || it.kind === "user") &&
      it.kenSource &&
      it.kenSource.conversationId === nextConversation &&
      threads.has(it.kenSource.runId)
    )
      return rows;
    if (playHidden.has(it.id)) return rows;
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
        kenThread={
          it.kind === "assistant" && it.completedReply
            ? threads.get(it.completedReply.runId)
            : undefined
        }
        onNextSteps={
          it.kind === "assistant" && it.completedReply?.conversationId === nextConversation
            ? onNextSteps
            : undefined
        }
        onTurnReview={it.kind === "turn_review" ? onTurnReview : undefined}
        item={it}
        view={chatView}
        animateIn={it.id >= liveFromId}
        consumeEntrance={consumeEntrance}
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
