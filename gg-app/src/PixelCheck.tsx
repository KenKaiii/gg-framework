/** The done mark: a wide, flat check drawn in square pixels like the critters. */
const PIXELS: readonly (readonly [number, number])[] = [
  [6, 0],
  [5, 1],
  [0, 2],
  [4, 2],
  [1, 3],
  [3, 3],
  [2, 4],
];

export function PixelCheck({ px = 2 }: { readonly px?: number }): React.ReactElement {
  return (
    <svg
      className="pixel-check"
      width={7 * px}
      height={5 * px}
      viewBox="0 0 7 5"
      shapeRendering="crispEdges"
      aria-hidden="true"
      focusable="false"
    >
      {PIXELS.map(([x, y]) => (
        <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill="currentColor" />
      ))}
    </svg>
  );
}

/** The stopped / failed mark: an × in the check's pixels, as tall as the check. */
const CROSS: readonly (readonly [number, number])[] = [
  [0, 0],
  [4, 0],
  [1, 1],
  [3, 1],
  [2, 2],
  [1, 3],
  [3, 3],
  [0, 4],
  [4, 4],
];

export function PixelCross({ px = 2 }: { readonly px?: number }): React.ReactElement {
  return (
    <svg
      className="pixel-cross"
      width={5 * px}
      height={5 * px}
      viewBox="0 0 5 5"
      shapeRendering="crispEdges"
      aria-hidden="true"
      focusable="false"
    >
      {CROSS.map(([x, y]) => (
        <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill="currentColor" />
      ))}
    </svg>
  );
}
