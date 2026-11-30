import { asciiStyle } from "./ascii-metrics";
import { groundText } from "./ascii-ground";
import { CritterMark } from "./CritterMark";
import { GROUND_CW } from "./useGroundFit";

/** One walker: critter, track start and end (fractions of the walkable width), lap seconds, offset. */
export type ParadeWalker = readonly [
  critter: string,
  x0: number,
  x1: number,
  lap: number,
  offset: number,
];

const LANES: readonly (readonly [number, number, number, number])[] = [
  [0, 0.45, 11, -3],
  [0.27, 0.79, 13, -9],
  [0.52, 1, 9, -1],
  [0.12, 0.91, 15, -6],
];

/** Pure: give each critter one of the parade's tracks. */
export function paradeOf(critters: readonly string[]): ParadeWalker[] {
  return critters.slice(0, LANES.length).map((c, i) => {
    const [x0, x1, lap, offset] = LANES[i] ?? [0, 1, 12, 0];
    return [c, x0, x1, lap, offset] as const;
  });
}

/**
 * Critters pacing back and forth on ASCII ground, each turning round at the
 * end of its track (CSS: .walker). Decoration: hidden from assistive tech.
 */
export function CritterParade({
  walkers,
  size = 22,
  cols = 88,
}: {
  readonly walkers: readonly ParadeWalker[];
  readonly size?: number;
  readonly cols?: number;
}): React.ReactElement {
  return (
    <div className="parade" aria-hidden="true">
      <div className="track">
        {walkers.map(([critter, x0, x1, lap, offset], i) => (
          <span
            key={`${critter}-${i}`}
            className="walker"
            style={
              {
                "--x0": x0,
                "--x1": x1,
                "--d": `${lap}s`,
                "--o": `${offset}s`,
                "--w": `${size}px`,
              } as React.CSSProperties
            }
          >
            <CritterMark critter={critter} size={size} walking align="bottom" />
          </span>
        ))}
      </div>
      <pre className="ascii ground" style={asciiStyle(GROUND_CW)}>
        {groundText(cols)}
      </pre>
    </div>
  );
}
