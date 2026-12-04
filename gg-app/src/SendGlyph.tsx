import { useState } from "react";
import { PIXEL_ICONS } from "./PixelIcon";

/** Every lit pixel of a pixel-icon's rows, as [x, y]. */
function pixels(rows: readonly string[], dx = 0, dy = 0): [number, number][] {
  const out: [number, number][] = [];
  rows.forEach((row, y) => {
    [...row].forEach((c, x) => {
      if (c === "#") out.push([x + dx, y + dy]);
    });
  });
  return out;
}

const ARROW = pixels(PIXEL_ICONS.send);
// The 5×5 stop square, centred in the arrow's 7×7 grid.
const STOP = pixels(PIXEL_ICONS.stop, 1, 1);
const ARROW_PATH = ARROW.map(([x, y]) => `M${x} ${y}h1v1h-1z`).join("");
/** How many trail copies follow the arrow out of the key. */
const TRAIL = 3;

type Vars = React.CSSProperties & Record<`--${string}`, number>;

/**
 * The send key's face, drawn pixel by pixel so each pixel can step on its
 * own: the arrow fills bottom-up as a draft arrives, shoots out of the key
 * on every send with a cooling trail, and the stop square builds from its
 * centre while a run goes. The key's state lives on the button (Deck.css).
 */
export function SendGlyph({ sendCount }: { readonly sendCount: number }): React.ReactElement {
  // Only sends after mount launch: a remounted composer must not replay one.
  const [base] = useState(sendCount);
  const launch = sendCount - base;
  return (
    <span className="sk-clip" aria-hidden="true">
      <svg className="sk" width="14" height="14" viewBox="0 0 7 7" shapeRendering="crispEdges">
        <g className="sk-arrow" key={`arrow-${launch}`} data-rise={launch > 0 || undefined}>
          {ARROW.map(([x, y]) => (
            <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" style={{ "--r": y } as Vars} />
          ))}
        </g>
        <g className="sk-stop">
          {STOP.map(([x, y]) => (
            <rect
              key={`${x}-${y}`}
              x={x}
              y={y}
              width="1"
              height="1"
              style={{ "--ring": Math.max(Math.abs(x - 3), Math.abs(y - 3)) } as Vars}
            />
          ))}
        </g>
        {launch > 0 && (
          <g className="sk-fly" key={`fly-${launch}`}>
            {Array.from({ length: TRAIL }, (_, i) => (
              <path key={i} className="sk-ghost" d={ARROW_PATH} style={{ "--i": i } as Vars} />
            ))}
          </g>
        )}
      </svg>
    </span>
  );
}
