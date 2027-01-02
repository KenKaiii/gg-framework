import { useState } from "react";
import { CritterMark } from "./CritterMark";
import type { CritterDef } from "./critter-sprites";
import { ShimmerText } from "./ShimmerText";
import { theme } from "./theme";

/** Where a critter row stands: drives the mark's walk and the text's grey. */
export type CritterTone = "working" | "done" | "failed" | "stopped";

/**
 * Text colour per tone, in the Studio's greys: brighter while the critters
 * work (and shimmering), quiet once they're back. The words say how it went.
 */
export const CRITTER_TONE_COLOR: Readonly<Record<CritterTone, string>> = {
  working: theme.textSecondary,
  done: theme.textDim,
  failed: theme.textSecondary,
  stopped: theme.textDim,
};

/**
 * One transcript line led by a critter: it walks while the
 * critters work and stands when they're back. Shared by the sub-agent row and
 * the compaction, hook, plan and security notices.
 */
export function CritterLine({
  critter,
  tone,
  text,
  color: colorOverride,
}: {
  critter: CritterDef;
  tone: CritterTone;
  text: string;
  /** Replaces the tone's colour (plan rows read in plan-mode amber). */
  color?: string | undefined;
}): React.ReactElement {
  const color = colorOverride ?? CRITTER_TONE_COLOR[tone];
  // The wording flips as the critters work ("Sent a critter off…" to "The
  // critter is back…"). Re-keying the text on its wording remounts it, so each
  // new line dissolves in. The first wording doesn't: a live row already
  // dissolves in as a whole, and restored history must not animate.
  const [firstText] = useState(text);
  const changed = text !== firstText;
  return (
    <div className="subagents subagents-compact critline" data-tone={tone}>
      <CritterMark
        critter={critter.id}
        size={16}
        walking={tone === "working"}
        resting={tone === "done" || tone === "failed" ? tone : "idle"}
        alpha={tone === "failed" ? 0.42 : undefined}
        className={`subagents-critter-${tone}`}
      />
      <span
        key={text}
        className={`subagents-compact-text${changed ? " dissolve-swap" : ""}`}
        style={{ color }}
      >
        {tone === "working" ? (
          <ShimmerText base={color} bright={theme.text}>
            {text}
          </ShimmerText>
        ) : (
          text
        )}
      </span>
    </div>
  );
}
