import { useState } from "react";
import type { CSSProperties } from "react";
import { usePiece } from "./AsciiHero";
import { asciiStyle } from "./ascii-metrics";
import { icosahedron, meta as icosaMeta } from "./vendor/ascii-rest/icosahedron";
import { DoneButton, FeatureCopy, ReleaseHistory, type LoungeProps } from "./WhatsNewParts";

/**
 * The "What's new" window in the Studio's look: Home's turning icosahedron
 * over the version, the notes on a quiet board, and one key to leave.
 */
export function WhatsNewLounge({
  latest,
  earlier,
  mode,
  onClose,
}: LoungeProps): React.ReactElement {
  const hype = mode === "hype";
  const [icosa] = useState(() => icosahedron({ cols: 40, rows: 18 }));
  const icosaRef = usePiece(icosa, icosaMeta.fps);
  return (
    <div className="wn-lounge">
      <header className="wn-lounge-head">
        <pre ref={icosaRef} className="ascii icosa" aria-hidden="true" style={asciiStyle(3)} />
        <h1 className="wn-lounge-version">{`What's new in GG Coder v${latest.version}`}</h1>
      </header>
      <div className="wn-board">
        <div className="wn-board-scroll">
          <h2 className="wn-board-title">{hype ? "Fresh off the press" : "New this time"}</h2>
          <ol className="wn-rows" aria-label={`New in v${latest.version}`}>
            {latest.items.map((item, i) => (
              <li key={i} className="wn-row wn-row-in" style={{ "--i": i } as CSSProperties}>
                <span className="wn-tag" aria-hidden="true">
                  {i + 1}
                </span>
                <div className="wn-row-copy">
                  <FeatureCopy item={item} />
                </div>
              </li>
            ))}
          </ol>
          <ReleaseHistory sections={earlier} delay={latest.items.length} />
        </div>
      </div>
      <footer className="wn-lounge-foot">
        <DoneButton label={hype ? "Let's go" : "Got it"} onClose={onClose} />
      </footer>
    </div>
  );
}
