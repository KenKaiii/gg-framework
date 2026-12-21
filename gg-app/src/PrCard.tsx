import { useEffect, useState } from "react";
import { Icon } from "./Icon";
import { getPrStatus, openUrl, type PrRef, type PrStatus } from "./agent";
import { knownPrStatus, prLabel, rememberPrStatus } from "./pr-card";
import { StatusGlyph, type SessionStatus } from "./StatusGlyph";

export type PrReply = "ship" | "changes";

/** How often an open card re-reads GitHub while the app sits idle. */
export const PR_REFRESH_MS = 2 * 60 * 1000;

/** Pure: the one-line state a resolved card folds to, or null while it's still open. */
export function prFoldedState(status: PrStatus | null, answer: PrReply | undefined): string | null {
  if (status?.state === "MERGED") return "Shipped";
  if (status?.state === "CLOSED") return "Closed";
  if (answer === "ship") return "Approved";
  if (answer === "changes") return "Changes requested";
  return null;
}

/** The status column's mark for a folded card: the sidebar's glyphs. */
function foldedGlyph(folded: string, running: boolean): SessionStatus {
  if (folded === "Shipped") return "ok";
  if (folded === "Closed") return "bad";
  return folded === "Approved" && running ? "run" : "idle";
}

/**
 * A PR the agent opened, after its run's reply. Shaped like the result of a
 * command (a chat card): what it is, its title, then its state and the actions.
 * Its title and state come from GitHub on mount, after every run, on window
 * focus and every couple of minutes while idle, until it's merged or closed.
 */
export function PrCard({
  pr,
  answer,
  after,
  running,
  onShip,
  onRequestChanges,
}: {
  pr: PrRef;
  answer?: PrReply;
  /** Set on the card that moved to the end once its answer's run ended. */
  after?: PrReply;
  running: boolean;
  onShip: (pr: PrRef) => void;
  onRequestChanges: (pr: PrRef) => void;
}): React.ReactElement {
  const [status, setStatus] = useState<PrStatus | null>(() => knownPrStatus(pr.url));
  // Until GitHub answers once, the buttons wait: the PR may already be merged.
  const [checked, setChecked] = useState(() => status !== null);
  const settled = status?.state === "MERGED" || status?.state === "CLOSED";
  useEffect(() => {
    if (running || settled) return;
    let alive = true;
    const read = (): void => {
      void getPrStatus(pr.url).then((next) => {
        if (!alive) return;
        if (next) {
          rememberPrStatus(pr.url, next);
          setStatus(next);
        }
        setChecked(true);
      });
    };
    read();
    const tick = window.setInterval(() => {
      if (document.visibilityState === "visible") read();
    }, PR_REFRESH_MS);
    window.addEventListener("focus", read);
    return () => {
      alive = false;
      window.clearInterval(tick);
      window.removeEventListener("focus", read);
    };
  }, [pr.url, running, settled]);

  const label = prLabel(pr);
  const reference = (
    <>
      <span className="trunc">
        {pr.owner}/{pr.repo}
      </span>
      #{pr.number}
    </>
  );
  const folded = prFoldedState(status, answer);
  if (folded) {
    const word = folded === "Approved" && running ? "Merging" : folded;
    return (
      <div className="chat-card-line">
        <StatusGlyph status={foldedGlyph(folded, running)} />
        <span className="chat-card-line-word">{word}</span>
        <button
          type="button"
          className="ilink chat-card-ref"
          aria-label={label}
          title={pr.url}
          onClick={() => void openUrl(pr.url)}
        >
          {reference}
        </button>
        {status?.title && <span className="chat-card-line-title">{status.title}</span>}
      </div>
    );
  }
  const notMerged = after === "ship" && status?.state === "OPEN";
  return (
    <div className="chat-card pr-card" role="group" aria-label={`Pull request ${label}`}>
      <div className="chat-card-head">
        <Icon name="branch" />
        <span className="chat-card-ref" title={label}>
          {reference}
        </span>
        {status?.head && status.base && (
          <span className="chat-card-sub" title={`${status.head} → ${status.base}`}>
            {status.head} → {status.base}
          </span>
        )}
        <button
          type="button"
          className="ilink chat-card-link"
          title={pr.url}
          onClick={() => void openUrl(pr.url)}
        >
          Open on GitHub
        </button>
      </div>
      <p className="chat-card-title">{status?.title || "Pull request"}</p>
      <div className="chat-card-foot">
        <span className="chat-card-state">
          {notMerged ? (
            <>
              <b>Not merged yet</b> · still open on GitHub
            </>
          ) : status?.state === "OPEN" ? (
            <>
              <b>Open</b> · waiting on you
            </>
          ) : checked || running ? (
            "Waiting on you"
          ) : (
            "Checking GitHub…"
          )}
        </span>
        {(checked || running) && (
          <div className="key-group" role="group" aria-label="Pull request actions">
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => onRequestChanges(pr)}
            >
              Request changes
            </button>
            <button type="button" className="btn btn-sm btn-primary" onClick={() => onShip(pr)}>
              Ship it
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
