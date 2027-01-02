import { useLayoutEffect, useRef } from "react";
import type { PlayCritter, PlayTint } from "./agent";
import type { SilhouetteAlign } from "./critter-silhouette";
import { FILL_SCALE } from "./DotCritter";
import { TINT_FALLBACK, drawCritter, motionFor, type CritterMood } from "./dot-critter";
import { heatRgb, mixRgb, tokenRgb, useThemeName } from "./studio-ink";
import { studioMotionAllowed, subscribeTick } from "./studio-ticker";

export interface CritterMarkProps {
  /** Critter id from critter-sprites.ts. */
  readonly critter: string;
  /** Box edge in CSS px. */
  readonly size: number;
  /** Walks (and hoppers hop) only while its project has a working session. */
  readonly walking: boolean;
  readonly resting?: Exclude<CritterMood, "working" | "needs">;
  readonly align?: SilhouetteAlign;
  /** Set for a meaningful image; otherwise the mark is decoration. */
  readonly label?: string;
  /** Ink strength; defaults to full while walking, dimmer at rest. */
  readonly alpha?: number;
  /** 0 to 1: how far toward --heat the ink is warmed (beaming in or out). */
  readonly heat?: number;
  /** A colour token to draw in instead of the critter's own colour. */
  readonly inkToken?: string;
  readonly className?: string;
  /** Draws the art across the whole box, as openbot's avatars fill theirs. */
  readonly fill?: boolean;
}

const BODIES: readonly PlayCritter["body"][] = ["wide", "round", "tall", "diamond", "gem"];
const EARS: readonly PlayCritter["ears"][] = ["cat", "round", "horn", "antenna", "none"];
const EYES: readonly PlayCritter["eyes"][] = ["normal", "close", "big", "wide"];
/** Play's colours, without the grey a teammate can wear. */
const TINTS: readonly PlayTint[] = (Object.keys(TINT_FALLBACK) as PlayTint[]).filter(
  (t) => t !== "grey",
);
/** Colours close enough to pass for each other side by side. */
const KIN: readonly (readonly PlayTint[])[] = [
  ["sky", "steel", "peri"],
  ["sage", "mint"],
  ["butter", "sand"],
];
const kinOf = (t: PlayTint): readonly PlayTint[] => KIN.find((k) => k.includes(t)) ?? [t];

/**
 * A critter's Softie look and colour, fixed by its key (a critter id, or a
 * project's folder). `avoid`: a colour whose family it must not wear, so it never passes for that teammate.
 */
export function dotLookFor(id: string, avoid?: PlayTint): PlayCritter {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  const pick = <T,>(list: readonly T[], salt: number): T =>
    list[(Math.imul(h ^ salt, 2654435761) >>> 0) % list.length] as T;
  const own = pick(TINTS, 29);
  return {
    body: pick(BODIES, 1),
    ears: pick(EARS, 7),
    eyes: pick(EYES, 13),
    tint: avoid ? unlike(own, avoid) : own,
  };
}

/** A look's identity: the same shape in the same colour family passes for the same critter. */
export function lookKey(c: PlayCritter): string {
  return `${c.body}/${c.ears}/${c.eyes}/${kinOf(c.tint)[0]}`;
}

/**
 * `dotLookFor`'s critter, unless one in `taken` (by `lookKey`) already looks like it: then
 * another drawn from its key, then the first free look of all. Only once all are taken, a twin.
 */
export function freeLookFor(
  id: string,
  avoid: PlayTint | undefined,
  taken: ReadonlySet<string>,
): PlayCritter {
  const first = dotLookFor(id, avoid);
  if (!taken.has(lookKey(first))) return first;
  for (let salt = 1; salt < 32; salt++) {
    const look = dotLookFor(`${id}#${salt}`, avoid);
    if (!taken.has(lookKey(look))) return look;
  }
  const banned = avoid ? kinOf(avoid) : [];
  for (const tint of TINTS) {
    if (banned.includes(tint)) continue;
    for (const body of BODIES)
      for (const ears of EARS)
        for (const eyes of EYES) {
          const look: PlayCritter = { body, ears, eyes, tint };
          if (!taken.has(lookKey(look))) return look;
        }
  }
  return first;
}

/** `own`, unless it is kin to `avoid`: then the next colour that isn't, so every other critter keeps its own. */
function unlike(own: PlayTint, avoid: PlayTint): PlayTint {
  const kin = kinOf(avoid);
  let i = TINTS.indexOf(own);
  while (kin.includes(TINTS[i] as PlayTint)) i = (i + 1) % TINTS.length;
  return TINTS[i] as PlayTint;
}

/** A critter as a Softie in its own colour, drawn on canvas. */
export function CritterMark({
  critter,
  size: box,
  walking,
  resting = "idle",
  align = "center",
  label,
  alpha,
  heat = 0,
  inkToken,
  className,
  fill = false,
}: CritterMarkProps): React.ReactElement {
  const size = fill ? Math.round(box * FILL_SCALE) : box;
  const ref = useRef<HTMLCanvasElement>(null);
  const theme = useThemeName();

  useLayoutEffect(() => {
    const cv = ref.current;
    const g = cv?.getContext("2d");
    if (!cv || !g) return;
    const dpr = Math.max(1, Math.round(window.devicePixelRatio || 1));
    cv.width = size * dpr;
    cv.height = size * dpr;
    const look = dotLookFor(critter);
    const own = tokenRgb(`--play-${look.tint}`, TINT_FALLBACK[look.tint]);
    const rgb = heat > 0 ? mixRgb(own, heatRgb(), heat) : inkToken ? tokenRgb(inkToken, own) : own;
    cv.style.opacity = String(alpha ?? (walking ? 1 : 0.62));
    const habit = { ...motionFor(critter), react: -1 };
    const still = !studioMotionAllowed();
    const k = size / 32;
    const paint = (t: number): void => {
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, size, size);
      g.scale(k, k);
      // Standing on a line: the feet (y 30) move to the box's bottom edge.
      if (align === "bottom") g.translate(0, 2);
      // At rest it stands still but keeps its glint; only walking moves the body.
      drawCritter(g, look, size, walking ? "working" : resting, t, rgb, still, habit, walking);
    };
    paint(still ? 0 : performance.now() / 1000);
    // At rest it stands still but keeps its glint; only walking moves the body.
    if (still) return;
    return subscribeTick(paint);
  }, [critter, size, walking, resting, align, alpha, heat, inkToken, theme]);

  return (
    <canvas
      ref={ref}
      className={`sil${className ? ` ${className}` : ""}`}
      data-critter={critter}
      data-walk={walking ? "" : undefined}
      // Filling: the bigger art overhangs its box evenly, which keeps its place in the layout.
      style={{ width: size, height: size, ...(fill ? { margin: (box - size) / 2 } : {}) }}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    />
  );
}
