export type TrophyTier = "bronze" | "silver" | "gold" | "platinum";

export type TrophyCategory =
  "start" | "flow" | "power" | "goals" | "modes" | "ship" | "habit" | "secret";

/** One trophy as the app shows it. Secret, unearned trophies arrive redacted. */
export interface TrophyView {
  id: string;
  title: string;
  tier: TrophyTier;
  category: TrophyCategory;
  description: string;
  hint: string;
  goal: number;
  /** Progress toward `goal`, capped at `goal`. */
  current: number;
  /** ISO time it was earned, or null. */
  unlockedAt: string | null;
  secret: boolean;
}

export interface TrophyCategoryView {
  id: TrophyCategory;
  label: string;
}

/** What the sidecar serves and broadcasts; the app renders it as is. */
export interface TrophySnapshot {
  trophies: TrophyView[];
  categories: TrophyCategoryView[];
  earned: number;
  total: number;
  /** Ids earned by the event this snapshot was produced by (empty otherwise). */
  unlocked: string[];
  /** Nonce of that event, for celebration dedupe. */
  eventNonce: string | null;
  /** True only on the frame sent to the window whose action earned them. */
  origin?: boolean;
}
