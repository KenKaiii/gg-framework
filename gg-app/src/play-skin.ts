import { createContext, useContext } from "react";
import type { PlayCritter, PlayTint } from "./agent";
import type { Item } from "./transcript-item";

/** Play's own face, on the rail and before a channel opens: grey, beside the captains' tints. */
export const LEAD_CRITTER: PlayCritter = {
  body: "wide",
  ears: "cat",
  eyes: "normal",
  tint: "grey",
};

/** Who a Play message is from: the face and name its row wears. */
export interface PlayFace {
  readonly name: string;
  readonly critter: PlayCritter;
}

/** Set while the window shows a Play thread: rows draw as openbot-style bubbles, html fences preview. */
export interface PlaySkin {
  /** The tint of the agent this thread talks to: your bubbles take it. */
  readonly tint: PlayTint;
  /** The agent this thread talks to: its replies wear this face and name. */
  readonly agent: PlayFace;
  /** Every face in the room by name, for messages delivered from someone else. */
  readonly faces: Readonly<Record<string, PlayCritter>>;
  /** A channel: many speakers, so the captain's replies wear its face and name too. */
  readonly channel: boolean;
  /** Open the coder session a reply came from (its Open work link). */
  readonly onOpenCoder?: (project: string, sessionPath: string) => void;
}

export const PlaySkinContext = createContext<PlaySkin | null>(null);

export function usePlaySkin(): PlaySkin | null {
  return useContext(PlaySkinContext);
}

/** Who wrote a row, for grouping: the thread's agent (its replies and its steps), or nobody (you, delivered messages with their own mark). */
function playAuthor(item: Item): string | null {
  return item.kind === "assistant" || item.kind === "tools" ? "agent" : null;
}

/** Rows that continue the run of the row above (same author, nothing between): no face or name again. */
export function playRunIds(items: readonly Item[]): ReadonlySet<number> {
  const out = new Set<number>();
  for (let i = 1; i < items.length; i++) {
    const author = playAuthor(items[i]);
    if (author !== null && author === playAuthor(items[i - 1])) out.add(items[i].id);
  }
  return out;
}
