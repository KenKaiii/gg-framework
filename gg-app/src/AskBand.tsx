import { useState } from "react";
import type { AskUserPrompt } from "./ask-user";

/**
 * An `ask_user` question's place in the transcript. An open question is asked
 * in the message box (AskPanel), so here it draws nothing; once answered or
 * cancelled it leaves one quiet line in the chat.
 */

type Answers = Record<string, string | string[]>;

/**
 * An answered question, collapsed. Reuses the transcript's shimmer label (the
 * same treatment as the "ideal?" hook) so a resolved ask reads as one of the
 * app's own quiet status lines rather than a green form-validation tick.
 *
 * The shimmer marks the moment of answering: it sweeps a couple of times when
 * the answer lands (`live`) and then rests. It used to loop forever, so every
 * answered question in a long chat kept animating, and opening history
 * replayed them all.
 */
function AnsweredLine({ text, live }: { text: string; live: boolean }): React.ReactElement {
  return (
    <div className="ask-answered" aria-live="polite">
      <span className={`user-msg ask-answered-bubble${live ? " is-live" : ""}`}>
        <span className="shimmer-text">{text}</span>
      </span>
    </div>
  );
}

export function AskBand({
  prompt,
  answers = {},
  sent,
  answeredLive,
  cancelled,
  answeredBy,
}: {
  prompt: AskUserPrompt;
  answers?: Answers;
  /** The answers have been sent to the blocked tool call. */
  sent?: boolean;
  /**
   * Answered just now in this window. The answered line moves to the end of the
   * chat as a new row, so it mounts already sent; this keeps its shimmer (the
   * mark of the moment of answering) instead of treating it as restored.
   */
  answeredLive?: boolean;
  /** The run ended (or the user closed it) without an answer. */
  cancelled?: boolean;
  /** Autopilot Ken answered it in the user's place. */
  answeredBy?: "ken";
}): React.ReactElement | null {
  const done = sent === true;
  // Settling dissolves in only when it happens while the row is mounted; a
  // restored, already-settled question lands as it is.
  const [settledAtMount] = useState(done || Boolean(cancelled));
  const settleClass = settledAtMount ? "" : " dissolve-in";

  if (cancelled && !done) {
    return (
      <div className={`ask-band is-closed${settleClass}`}>
        <span className="ask-closed">
          This question was cancelled, so it no longer needs an answer.
        </span>
      </div>
    );
  }

  if (!done) return null;

  const text = prompt.questions
    .map((q) => {
      const value = answers[q.id];
      return Array.isArray(value) ? value.join(", ") : value;
    })
    .filter(Boolean)
    .join(" · ");
  return (
    <div className={`ask-band is-done${settleClass}`}>
      <AnsweredLine
        text={answeredBy === "ken" ? `Ken: ${text}` : text}
        live={!settledAtMount || answeredLive === true}
      />
    </div>
  );
}
