import { SolarIcon } from "./SolarIcon";
interface Props {
  /** The reader has scrolled up, so the chat no longer follows new output. */
  away: boolean;
  /** New rows arrived below while the reader was scrolled up. */
  hasNew: boolean;
  /**
   * Where a question still waiting on the user sits, when it is off screen:
   * above the view (the agent kept talking after asking it) or below it (the
   * reader scrolled up past it). Null when there is none, or it is on screen.
   */
  askAt: "above" | "below" | null;
  onScrollToBottom: () => void;
  onJumpToNew: () => void;
  onJumpToAsk: () => void;
}

/**
 * The transcript's floating way around: a pill centred along the bottom edge
 * and a scroll-to-bottom button in the bottom-right corner. Both float over the
 * chat viewport (anchored to `.transcript-frame`, like the export pill).
 *
 * The centre pill says the most useful thing first: an unanswered question out
 * of view ("You have a new question", which the agent is blocked on) wins over
 * "You have new chats", which only shows while scrolled up.
 *
 * Always mounted so the exit fade can play; hidden ones leave the tab order
 * and the accessibility tree, matching `pointer-events: none`.
 */
export function TranscriptJumpControls({
  away,
  hasNew,
  askAt,
  onScrollToBottom,
  onJumpToNew,
  onJumpToAsk,
}: Props): React.ReactElement {
  const showAsk = askAt !== null;
  const showNew = !showAsk && away && hasNew;
  return (
    <>
      <button
        type="button"
        className={`transcript-new-pill transcript-ask-pill${showAsk ? " visible" : ""}`}
        onClick={onJumpToAsk}
        data-dust=""
        aria-hidden={!showAsk}
        tabIndex={showAsk ? 0 : -1}
        aria-label="You have a new question"
        title="Jump to the question"
      >
        {askAt === "below" ? <ArrowDown /> : <ArrowUp />}
        <span>You have a new question</span>
      </button>
      <button
        type="button"
        className={`transcript-new-pill${showNew ? " visible" : ""}`}
        onClick={onJumpToNew}
        data-dust=""
        aria-hidden={!showNew}
        tabIndex={showNew ? 0 : -1}
        aria-label="You have new chats"
        title="Jump to new chats"
      >
        <ArrowDown />
        <span>You have new chats</span>
      </button>
      <button
        type="button"
        className={`transcript-to-bottom${away ? " visible" : ""}`}
        data-dust=""
        onClick={onScrollToBottom}
        aria-hidden={!away}
        tabIndex={away ? 0 : -1}
        aria-label="Scroll to bottom"
        title="Scroll to bottom"
      >
        <ArrowDown />
      </button>
    </>
  );
}

function ArrowDown(): React.ReactElement {
  return <SolarIcon name="down" />;
}

function ArrowUp(): React.ReactElement {
  return <SolarIcon name="send" />;
}
