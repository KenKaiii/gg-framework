/** Rank-up event embedded in the file so watcher-side sidecars can re-broadcast it once. */
export interface LevelUpEvent {
  from: number;
  to: number;
  rankName: string;
}

/** One named rank of the 1000-level ladder, as sent to the webview. */
export interface RankLadderEntry {
  /** First level at which this rank is earned (ranks span 10 levels above level 50). */
  level: number;
  name: string;
  tier: number;
  tierName: string;
  effectId: string;
  /** Cumulative XP required to reach this level. */
  xpRequired: number;
}

/** What the sidecar broadcasts/serves — the webview renders this verbatim. */
export interface ProgressSnapshot {
  level: number;
  rankName: string;
  tier: number;
  tierName: string;
  tierGlyph: string;
  effectId: string;
  xp: number;
  xpIntoLevel: number;
  xpForLevel: number;
  /** 0–100 percent toward the next level. */
  percent: number;
  streak: { current: number; best: number };
  totals: {
    prompts: number;
    commits: number;
    linesShipped: number;
    projects: number;
  };
  xpBySource: {
    prompts: number;
    commits: number;
    streakBonus: number;
  };
  memberSince: string;
  ladder: RankLadderEntry[];
  levelUp: LevelUpEvent | null;
  /** Nonce of the award event this snapshot was produced by (for celebration dedupe). */
  eventNonce: string | null;
  /** True only on the SSE frame sent to the window whose run earned the XP.
   *  Gates window-local feedback (sounds, XP chips); absent on GET /progress. */
  origin?: boolean;
}
