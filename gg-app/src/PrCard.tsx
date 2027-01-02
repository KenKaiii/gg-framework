import { useEffect, useState } from "react";
import { Icon } from "./Icon";
import { getPrStatus, openUrl, type PrRef, type PrStatus } from "./agent";
import { knownPrStatus, prLabel, rememberPrStatus } from "./pr-card";
import { StatusGlyph } from "./StatusGlyph";
import { MessageTime } from "./TimeMarker";

export type PrReply = "ship" | "changes";

export const PR_REFRESH_MS = 2 * 60 * 1000;

export function prFoldedState(status: PrStatus | null, answer: PrReply | undefined): string | null {
  if (status?.state === "MERGED") return "Shipped";
  if (status?.state === "CLOSED") return "Closed";
  if (answer === "ship") return "Approved";
  if (answer === "changes") return "Changes requested";
  return null;
}

export function PrCard({
  pr,
  answer,
  after,
  running,
  at,
  branchActions,
  onShip,
  onRequestChanges,
}: {
  pr: PrRef;
  answer?: PrReply;
  after?: PrReply;
  running: boolean;
  at?: number;
  // Present only for a confirmed local merge; null once its suggestion is dismissed.
  branchActions?: React.ReactElement | null;
  onShip: (pr: PrRef) => void;
  onRequestChanges: (pr: PrRef) => void;
}): React.ReactElement {
  const [status, setStatus] = useState<PrStatus | null>(() => knownPrStatus(pr.url));
  const confirmed = branchActions !== undefined;
  useEffect(() => {
    if (!confirmed) return;
    const cached = knownPrStatus(pr.url);
    setStatus(
      cached?.state === "MERGED"
        ? cached
        : rememberPrStatus(pr.url, { title: "", ...cached, state: "MERGED" }),
    );
  }, [confirmed, pr.url]);
  const settled =
    (status?.state === "MERGED" && Boolean(status.title)) || status?.state === "CLOSED";
  // A cached open PR predates the merge attempt. Keep its title, not its actions.
  const [checked, setChecked] = useState(() => status !== null && after !== "ship");
  useEffect(() => {
    if (running || settled) return;
    let alive = true;
    const read = (): void => {
      void getPrStatus(pr.url).then((next) => {
        if (!alive) return;
        if (next) {
          setStatus(rememberPrStatus(pr.url, next));
        } else if (after === "ship" && knownPrStatus(pr.url)?.state !== "MERGED") setStatus(null);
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
  }, [pr.url, running, settled, after]);

  const label = prLabel(pr);
  const branches = status?.head && status.base ? `${status.head} → ${status.base}` : "";
  const title = status?.title || "Pull request";
  const folded = confirmed ? "Shipped" : prFoldedState(status, answer);
  let word = folded;
  if (folded === "Approved" && running) word = "Merging";
  if (!folded) {
    if (!checked) word = "Checking GitHub…";
    else if (!status) word = after === "ship" ? "Check GitHub" : "Waiting on you";
    else word = after === "ship" ? "Not merged yet" : "Open";
  }
  const quiet = word === "Open" || word === "Shipped";
  return (
    <div className="pr-card" role="group" aria-label={`Pull request ${label}`}>
      <div className="pr-line">
        <div className="pr-summary">
          <span className="pr-mark" key={word} title={word ?? undefined}>
            {folded === "Shipped" ? (
              <StatusGlyph status="ok" />
            ) : folded === "Closed" ? (
              <StatusGlyph status="stop" />
            ) : (
              <Icon name="branch" />
            )}
          </span>
          <button
            type="button"
            className="ilink pr-ref"
            aria-label="Open on GitHub"
            title={label}
            onClick={() => void openUrl(pr.url)}
          >
            <span className="trunc">
              {pr.owner}/{pr.repo}
            </span>
            #{pr.number}
          </button>
          <span className="trunc pr-title" title={branches ? `${title}\n${branches}` : title}>
            {title}
          </span>
          {at !== undefined && <MessageTime at={at} />}
        </div>
        <span role="status" className={quiet ? "sr-only" : "pr-state trunc"}>
          {word}
        </span>
        {branches && (
          <span className={quiet ? "pr-branches trunc" : "sr-only"} title={branches}>
            {branchActions ? status?.head : branches}
          </span>
        )}
        {branchActions ??
          (!folded && checked && (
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
          ))}
      </div>
    </div>
  );
}
