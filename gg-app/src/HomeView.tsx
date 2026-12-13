import type { ReactNode } from "react";
import { AsciiHero, GOAL_WORDS, PLAY_PHRASES } from "./AsciiHero";
import { SolarIcon } from "./SolarIcon";
import type { SolarIconName } from "./solar-icons";

export function ModeStart({
  mode,
  children,
}: {
  readonly mode: "play" | "goal";
  readonly children: ReactNode;
}): React.ReactElement {
  return (
    <div className="home2 mode-start">
      <AsciiHero
        phrases={mode === "play" ? PLAY_PHRASES : GOAL_WORDS}
        heading={mode === "play" ? "Let's play" : "New goal"}
      />
      <div className="mode-start-actions">{children}</div>
    </div>
  );
}

/** A suggestion card: built from what the app already knows (checks, git, setup). */
export interface HomeCard {
  readonly id: string;
  readonly icon: SolarIconName;
  readonly text: string;
  /** A line more on what the card does, on hover. */
  readonly title?: string;
  readonly onPick: () => void;
}

/**
 * The empty-session page: the ASCII hero with the critters on its letters,
 * then suggestions (hidden when there's nothing to suggest) over whatever
 * starts the session: the real message box in a workspace, a start key on a
 * fresh window.
 */
export function HomeView({
  phrases,
  heading,
  critters,
  cards,
  children,
}: {
  /** The hero's phrases and heading, when this page isn't the code one (AsciiHero). */
  readonly phrases?: readonly string[];
  readonly heading?: string;
  /** Critter keys that walk on the hero's letters (the projects' folders). */
  readonly critters: readonly string[];
  readonly cards: readonly HomeCard[];
  readonly children?: ReactNode;
}): React.ReactElement {
  return (
    <div className="home2">
      <AsciiHero phrases={phrases} heading={heading} critters={critters} />
      <div className="bottom">
        {cards.length > 0 && (
          <div className="sugg" role="list" aria-label="Suggestions">
            {cards.slice(0, 3).map((card) => (
              <div key={card.id} role="listitem" className="sugg-item">
                <button type="button" className="card" title={card.title} onClick={card.onPick}>
                  <SolarIcon name={card.icon} size={24} />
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
