import { useEffect, useRef } from "react";
import { paintSilhouette, silhouetteFor, type SilhouetteAlign } from "./critter-silhouette";
import { hotInk, ink, useThemeName } from "./studio-ink";
import { subscribeTick } from "./studio-ticker";

export interface CritterMarkProps {
  /** Critter id from critter-sprites.ts. */
  readonly critter: string;
  /** Box edge in CSS px. */
  readonly size: number;
  /** Walks (and hoppers hop) only while its project has a working session. */
  readonly walking: boolean;
  readonly align?: SilhouetteAlign;
  /** Set for a meaningful image; otherwise the mark is decoration. */
  readonly label?: string;
  /** Ink strength; defaults to full while walking, dimmer at rest. */
  readonly alpha?: number;
  /** 0 to 1: how far toward --heat the ink is warmed (beaming in or out). */
  readonly heat?: number;
  readonly className?: string;
}

/** A critter as a flat 9×9 silhouette in the theme's ink, drawn on canvas. */
export function CritterMark({
  critter,
  size,
  walking,
  align = "center",
  label,
  alpha,
  heat = 0,
  className,
}: CritterMarkProps): React.ReactElement {
  const ref = useRef<HTMLCanvasElement>(null);
  const theme = useThemeName();

  useEffect(() => {
    const cv = ref.current;
    const g = cv?.getContext("2d");
    if (!cv || !g) return;
    const dpr = Math.max(1, Math.round(window.devicePixelRatio || 1));
    cv.width = size * dpr;
    cv.height = size * dpr;
    const pair = silhouetteFor(critter);
    const a = alpha ?? (walking ? 1 : 0.62);
    const color = heat > 0 ? hotInk(heat, a) : ink(a);
    const paint = (frame: 0 | 1): void => {
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, size, size);
      paintSilhouette(g, pair, frame, size, color, align);
    };
    paint(0);
    if (!walking) return;
    let shown: 0 | 1 = 0;
    return subscribeTick((t) => {
      const frame = (Math.floor(t * 3.5) % 2) as 0 | 1;
      if (frame === shown) return;
      shown = frame;
      paint(frame);
    });
  }, [critter, size, walking, align, alpha, heat, theme]);

  return (
    <canvas
      ref={ref}
      className={`sil${className ? ` ${className}` : ""}`}
      data-critter={critter}
      data-walk={walking ? "" : undefined}
      style={{ width: size, height: size }}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    />
  );
}
