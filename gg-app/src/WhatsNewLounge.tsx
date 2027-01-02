import type { CSSProperties } from "react";
import { asciiFluidStyle } from "./ascii-metrics";
import { Icon } from "./Icon";
import { dissolve } from "./vendor/ascii-rest/dissolve";
import { shortDate } from "./whatsnew-content";
import { DoneButton, FeatureCopy, ReleaseHistory, type LoungeProps } from "./WhatsNewParts";
import { Yaa } from "./Yaa";

// Home's lettering, settled so the title stays readable while the notes scroll.
const COLS = 112;
const title = dissolve({ words: ["WHAT'S NEW"], cols: COLS, rows: 9, align: "start" })(0);

export function WhatsNewLounge({
  latest,
  earlier,
  mode,
  onClose,
}: LoungeProps): React.ReactElement {
  const hype = mode === "hype";
  return (
    <div className="studio studio-win wn-lounge" data-layout="solo">
      <header className="wn-lounge-head">
        <Yaa pose="wave" />
        <div className="wn-title">
          <h1 className="sr-only">{`What's new in GG Coder v${latest.version}`}</h1>
          <pre className="ascii" aria-hidden="true" style={asciiFluidStyle(2.5, COLS, 1)}>
            {title}
          </pre>
          <span aria-hidden="true">GG Coder v{latest.version}</span>
        </div>
        <button
          className="modal-close"
          type="button"
          data-dust=""
          aria-label="Close"
          title="Close"
          onClick={onClose}
        >
          <Icon name="close" />
        </button>
      </header>
      <div className="wn-board-scroll" role="region" aria-labelledby="wn-latest" tabIndex={0}>
        <div className="wn-board cs-col">
          <div className="wn-section-head">
            <h2 id="wn-latest">{hype ? "Fresh off the press" : "New this time"}</h2>
            <time dateTime={latest.date}>{shortDate(latest.date)}</time>
          </div>
          <ol className="wn-rows cs-rows" aria-label={`New in v${latest.version}`}>
            {latest.items.map((item, i) => (
              <li key={i} className="wn-row cs-row wn-row-in" style={{ "--i": i } as CSSProperties}>
                <span className="wn-tag" aria-hidden="true">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <div className="cs-txt">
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
