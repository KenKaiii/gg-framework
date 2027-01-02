import { useState } from "react";
import { useRememberedToggle } from "./remembered-toggle";
import {
  answerPlayRequest,
  type PlayAskQuestionView,
  type PlayRequest,
  type PlayState,
} from "./agent";
import { DotCritter } from "./DotCritter";
import { folderName } from "./PlaySidebar";
import { coderCritter } from "./play-faces";
import { Icon } from "./Icon";
import { StatusGlyph } from "./StatusGlyph";
import { LEAD_CRITTER } from "./play-skin";

const YES = "Yes";
const NO = "No";

/** The quick answers a request offers in the tray: Approve/Reject, or its first few choices. */
export function quickAnswers(
  question: PlayAskQuestionView,
): Array<{ label: string; value: string; primary: boolean }> | null {
  if (question.kind === "confirm") {
    return [
      { label: "Reject", value: NO, primary: false },
      { label: "Approve", value: YES, primary: true },
    ];
  }
  if (question.kind === "choice" && question.options && question.options.length <= 3) {
    // The recommended answer goes last, where Approve sits.
    return question.options
      .map((o) => ({
        label: o.label,
        value: o.value ?? o.label,
        primary: o.recommended === true,
      }))
      .sort((a, b) => Number(a.primary) - Number(b.primary));
  }
  return null;
}

/** Where the tray is: a channel's captain (project null), or one coder session. */
export interface PlayTrayPlace {
  readonly channelId: string;
  readonly project: string | null;
  readonly sessionPath?: string | null;
}

/** The to-dos a place shows: a captain, its whole channel's; a coder, only its own session's. */
export function requestsFor(
  requests: readonly PlayRequest[],
  place: PlayTrayPlace | null,
): PlayRequest[] {
  if (!place) return [];
  return requests.filter((r) => {
    if (r.channelId !== place.channelId) return false;
    if (place.project === null) return true;
    if (r.project !== place.project) return false;
    return !place.sessionPath || !r.sessionPath || r.sessionPath === place.sessionPath;
  });
}

/** The to-dos inbox, inside the message box above the input. */
export function PlayRequestsTray({
  state,
  place,
  onView,
}: {
  readonly state: PlayState | null;
  readonly place: PlayTrayPlace | null;
  /** Show the question where it was asked: here, or in the coder session asking it. */
  readonly onView: (request: PlayRequest) => void;
}): React.ReactElement | null {
  const [open, setOpen] = useRememberedToggle("play-requests-tray", true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const requests = requestsFor(state?.requests ?? [], place);
  if (requests.length === 0) return null;
  const answer = (request: PlayRequest, questionId: string, value: string): void => {
    setBusy(request.askId);
    setError(null);
    void answerPlayRequest(request.sessionId, request.askId, { [questionId]: value })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => setBusy(null));
  };
  return (
    <section className="play-tray" aria-label="Requests">
      <button
        type="button"
        className="play-tray-h"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <StatusGlyph status="ask" />
        <span className="play-tray-ttl">Needs you</span>
        <span className="play-tray-cnt">
          {requests.length} request{requests.length === 1 ? "" : "s"}
        </span>
        <Icon name="chev" className="play-tray-chev" />
      </button>
      {open && (
        <div className="play-tray-b">
          {requests.map((request) => {
            const channel = state?.channels.find((c) => c.id === request.channelId);
            // Who asked: the channel's captain, or the coder of a project in it.
            const who = request.project
              ? folderName(request.project)
              : (channel?.lead.name ?? "The captain");
            const face = request.project
              ? coderCritter(state?.channels, channel, request.project)
              : (channel?.lead.critter ?? LEAD_CRITTER);
            const first = request.questions[0];
            const quick = first && request.questions.length === 1 ? quickAnswers(first) : null;
            return (
              <div key={`${request.sessionId}:${request.askId}`} className="play-tq">
                <DotCritter critter={face} size={24} mood="needs" />
                {/* The question itself opens it where it was asked: no View key taking room. */}
                <button
                  type="button"
                  className="play-tq-t"
                  aria-label={`View ${who}'s question: ${first?.question ?? "A question"}`}
                  title={first?.detail ?? "View the question"}
                  onClick={() => onView(request)}
                >
                  <b>{first?.question ?? "A question"}</b>
                  <span>{who}</span>
                </button>
                <div className="play-tq-acts">
                  {quick &&
                    first &&
                    quick.map((q) => (
                      <button
                        key={q.value}
                        type="button"
                        className={`key key-sm${q.primary ? " primary" : ""}`}
                        disabled={busy === request.askId}
                        onClick={() => answer(request, first.id, q.value)}
                      >
                        {q.label}
                      </button>
                    ))}
                </div>
              </div>
            );
          })}
          {error && (
            <p className="play-tray-error" role="alert">
              Couldn't answer: {error}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
