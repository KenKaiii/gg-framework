import { useEffect, useState, type ReactNode } from "react";
import type { StartMode } from "./IconRail";
import { startGreetings } from "./start-greetings";
import { Icon } from "./Icon";
import type { IconName } from "./icons";

let recent: string[] = [];

export function StartGreeting({ mode }: { readonly mode: StartMode }): React.ReactElement {
  const [line] = useState(() => {
    const choices = startGreetings(mode, new Date()).filter((text) => !recent.includes(text));
    return choices[Math.floor(Math.random() * choices.length)]!;
  });
  // Only committed visits count, not speculative renders or draft edits.
  useEffect(() => {
    recent = [line, ...recent.filter((text) => text !== line)].slice(0, 10);
  }, [line]);
  return <div className="start-greeting">{line}</div>;
}

export function HomeView({
  heading,
  greeting,
  children,
}: {
  readonly heading: string;
  readonly greeting?: StartMode;
  readonly children: ReactNode;
}): React.ReactElement {
  return (
    <div className="home2">
      <h1 className="sr-only">{heading}</h1>
      <div className="mode-start-actions">
        {greeting && <StartGreeting key={greeting} mode={greeting} />}
        {children}
      </div>
    </div>
  );
}

export interface HomeCard {
  readonly id: string;
  readonly icon: IconName;
  readonly text: string;
  readonly title?: string;
  readonly onPick: () => void;
}

export function HomeSuggestions({
  cards,
  composerFull = false,
}: {
  readonly cards: readonly HomeCard[];
  readonly composerFull?: boolean;
}): React.ReactElement | null {
  if (!cards.length) return null;
  return (
    <div className="bottom" inert={composerFull}>
      <div className="sugg" role="list" aria-label="Suggestions">
        {cards.slice(0, 3).map((card) => (
          <div key={card.id} role="listitem" className="sugg-item">
            <button type="button" className="card" title={card.title} onClick={card.onPick}>
              <Icon name={card.icon} size={16} />
              <span>{card.text}</span>
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
