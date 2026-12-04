import { useEffect, useRef } from "react";
import { PixelIcon } from "./PixelIcon";
import type { Trophy, TrophySnapshot } from "./agent";
import { asciiStyle } from "./ascii-metrics";
import { viewportScale } from "./motion-geometry";
import { PIXEL_MARKS, pixelText } from "./PixelMark";
import { prefersReducedMotion } from "./transcript-motion";
import { TIER_NAME } from "./TrophiesPanel";
import { playTrophyUnlock } from "./trophy-sound";

// Mirrors of the App.css easing tokens (checked by scripts/motion-tokens.test.mjs).
const EASE_OUT = "cubic-bezier(0.22, 1, 0.36, 1)";
const EASE_EXPO = "cubic-bezier(0.16, 1, 0.3, 1)";
const EASE_IN = "cubic-bezier(0.4, 0, 1, 1)";

const LEVEL = { bronze: 0, silver: 1, gold: 2, platinum: 3 } as const;
/** How long the card waits once its cup is whole. Hover or focus pauses it. */
const HOLD_MS = 7000;
/** The grains a cell passes through on its way to its final block. */
const GRAINS = "░▒▓";
const CUP = pixelText(PIXEL_MARKS.trophy);

/**
 * The unlock's beats for a tier, which the chime follows (trophy-sound.ts):
 * rarer trophies take longer to print and ring a longer phrase.
 */
export function trophyTimeline(tier: Trophy["tier"]) {
  const level = LEVEL[tier];
  const charge = 0.5;
  const chargeFor = 1 + level * 0.35;
  const turns = 1 + level;
  const spinFor = 0.8 + level * 0.16;
  return { level, charge, chargeFor, turns, spinFor, end: charge + chargeFor + spinFor };
}

/**
 * Pure: the cup part-printed. `p` runs 0 → 1; each cell has its own moment
 * (`seeds`), passing through ░▒▓ just before it lands on its final block.
 */
export function cupFrame(p: number, seeds: readonly number[], tick: number): string {
  let i = 0;
  return [...CUP]
    .map((ch) => {
      if (ch === "\n") return ch;
      const at = seeds[i++] ?? 0;
      if (ch === " " || p >= at) return ch;
      if (p < at - 0.3) return " ";
      return GRAINS[(tick + i) % GRAINS.length] ?? "░";
    })
    .join("");
}

/**
 * The trophy unlock: a frosted card in the corner where toasts live. Its cup
 * prints itself out of ░▒▓ grains in time with the chime (longer for rarer
 * tiers), it waits a few seconds, then files itself into the deck's trophies
 * key. It never blocks work. Reduced motion: it fades in whole.
 */
export function TrophyUnlock({
  trophy,
  snapshot,
  onOpenTrophies,
  onDone,
}: {
  trophy: Trophy;
  snapshot: TrophySnapshot | null;
  onOpenTrophies: () => void;
  onDone: () => void;
}): React.ReactElement {
  const wrapRef = useRef<HTMLDivElement>(null);
  const cupRef = useRef<HTMLPreElement>(null);
  const leaveRef = useRef<() => void>(() => {});
  const doneRef = useRef(onDone);
  useEffect(() => {
    doneRef.current = onDone;
  }, [onDone]);

  useEffect(() => {
    const wrap = wrapRef.current;
    const cup = cupRef.current;
    if (!wrap || !cup) return;
    const reduced = prefersReducedMotion() || typeof wrap.animate !== "function";
    const tl = trophyTimeline(trophy.tier);
    const animations: Animation[] = [];
    const timers: number[] = [];
    let raf = 0;
    let finished = false;
    const anim = (el: Element, kf: Keyframe[], o: KeyframeAnimationOptions): Animation => {
      const a = el.animate(kf, { fill: "both", ...o });
      animations.push(a);
      return a;
    };
    const stopSound = playTrophyUnlock(tl, reduced);
    const finish = (): void => {
      if (finished) return;
      finished = true;
      doneRef.current();
    };

    // Whole: count down the hold, paused while it's pointed at or focused.
    const hold = (): void => {
      let left = HOLD_MS;
      const tick = window.setInterval(() => {
        if (!wrap.matches(":hover") && !wrap.contains(document.activeElement)) left -= 100;
        if (left <= 0) {
          window.clearInterval(tick);
          leaveRef.current();
        }
      }, 100);
      timers.push(tick);
    };

    // Exit: shrink and arc into the trophies key, which lights up as it lands.
    let leaving = false;
    leaveRef.current = () => {
      if (leaving) return;
      leaving = true;
      wrap.inert = true;
      const key = document.querySelector<HTMLElement>("[data-trophy-key]");
      if (reduced || !key) {
        anim(wrap, [{ opacity: 1 }, { opacity: 0 }], {
          duration: 240,
          easing: EASE_IN,
        }).finished.then(finish, finish);
        return;
      }
      const r = wrap.getBoundingClientRect();
      const k = key.getBoundingClientRect();
      const scale = viewportScale(wrap, r);
      const dx = (k.left + k.width / 2 - (r.left + r.width / 2)) / scale;
      const dy = (k.top + k.height / 2 - (r.top + r.height / 2)) / scale;
      const frames: Keyframe[] = [];
      for (let i = 0; i <= 24; i++) {
        const u = i / 24;
        const e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
        frames.push({
          transform: `translate(${dx * e}px, ${dy * e - Math.sin(Math.PI * e) * 60}px) scale(${1 - 0.94 * e})`,
          opacity: e > 0.9 ? 1 - (e - 0.9) * 10 : 1,
        });
      }
      anim(wrap, frames, { duration: 620, easing: "linear" }).finished.then(() => {
        key.animate(
          [{ transform: "scale(1)" }, { transform: "scale(0.9)" }, { transform: "scale(1)" }],
          { duration: 360, easing: EASE_OUT },
        );
        key.setAttribute("data-trophy-lit", "");
        window.setTimeout(() => key.removeAttribute("data-trophy-lit"), 1400);
        finish();
      }, finish);
    };

    if (reduced) {
      cup.textContent = CUP;
      anim(wrap, [{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: EASE_OUT });
      hold();
    } else {
      anim(
        wrap,
        [
          { transform: "translateY(24px)", opacity: 0 },
          { transform: "none", opacity: 1 },
        ],
        { duration: 420, easing: EASE_EXPO },
      );
      // Cells land at random through the chime, the last as its bell rings.
      const seeds = [...CUP].filter((c) => c !== "\n").map(() => 0.3 + Math.random() * 0.7);
      const from = tl.charge * 1000;
      const span = (tl.end - tl.charge) * 1000;
      const start = performance.now();
      let frame = -1;
      const step = (now: number): void => {
        const p = Math.max(0, Math.min(1, (now - start - from) / span));
        const f = Math.floor((now - start) / 70);
        if (f !== frame || p >= 1) {
          frame = f;
          cup.textContent = cupFrame(p, seeds, f);
        }
        if (p < 1) raf = requestAnimationFrame(step);
        else hold();
      };
      cup.textContent = cupFrame(0, seeds, 0);
      raf = requestAnimationFrame(step);
    }

    return () => {
      for (const a of animations) a.cancel();
      for (const t of timers) window.clearInterval(t);
      cancelAnimationFrame(raf);
      stopSound();
    };
  }, [trophy.id, trophy.tier]);

  return (
    <div className="trophy-unlock">
      <span className="sr-only" role="status">
        {`${TIER_NAME[trophy.tier]} trophy earned: ${trophy.title}. ${trophy.description}`}
      </span>
      <div ref={wrapRef} className="tu-card" data-tier={trophy.tier}>
        <pre ref={cupRef} className="ascii tu-cup" aria-hidden="true" style={asciiStyle(5)} />
        <div className="tu-main">
          <div className="tu-head">
            <div className="tu-id">
              <span className="tu-eyebrow">{TIER_NAME[trophy.tier]} trophy earned</span>
              <span className="tu-title">{trophy.title}</span>
            </div>
            <button
              type="button"
              className="key key-icon key-sm"
              aria-label="Dismiss"
              title="Dismiss"
              onClick={() => leaveRef.current()}
            >
              <PixelIcon name="close" />
            </button>
          </div>
          <p className="tu-desc">{trophy.description}</p>
          <div className="tu-foot">
            {snapshot && (
              <span className="tu-count">
                {snapshot.earned} of {snapshot.total} trophies
              </span>
            )}
            <button
              type="button"
              className="tu-link"
              onClick={() => {
                onOpenTrophies();
                leaveRef.current();
              }}
            >
              See all trophies
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
