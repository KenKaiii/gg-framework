import type { ReactNode } from "react";
import { AsciiHero } from "./AsciiHero";
import { CritterParade, type ParadeWalker } from "./CritterParade";
import { PixelMark, type PixelMarkName } from "./PixelMark";

/** A suggestion card: built from what the app already knows (checks, git, setup). */
export interface HomeCard {
  readonly id: string;
  readonly icon: PixelMarkName;
  readonly text: string;
  /** A line more on what the card does, on hover. */
  readonly title?: string;
  readonly onPick: () => void;
}

/**
 * The empty-session page: the ASCII hero with the critter parade under it,
 * then suggestions (hidden when there's nothing to suggest) over whatever
 * starts the session: the real message box in a workspace, a start key on a
 * fresh window.
 */
export function HomeView({
  phrases,
  heading,
  walkers,
  cards,
  lead,
  children,
}: {
  /** The hero's phrases and heading, when this page isn't the code one (AsciiHero). */
  readonly phrases?: readonly string[];
  readonly heading?: string;
  readonly walkers: readonly ParadeWalker[];
  readonly cards: readonly HomeCard[];
  /** Left of the cards' header row (version, What's new). */
  readonly lead?: ReactNode;
  readonly children?: ReactNode;
}): React.ReactElement {
  return (
    <div className="home2">
      <AsciiHero phrases={phrases} heading={heading}>
        <CritterParade walkers={walkers} />
      </AsciiHero>
      <div className="bottom">
        {lead && (
          <div className="sugg-head">
            <span className="sugg-lead">{lead}</span>
          </div>
        )}
        {cards.length > 0 && (
          <div className="sugg" role="list" aria-label="Suggestions">
            {cards.map((card) => (
              <div key={card.id} role="listitem" className="sugg-item">
                <button type="button" className="card" title={card.title} onClick={card.onPick}>
                  <PixelMark name={card.icon} />
                  <span>{card.text}</span>
                </button>
              </div>
            ))}
          </div>
        )}
        {children}
      </div>
    </div>
  );
}
