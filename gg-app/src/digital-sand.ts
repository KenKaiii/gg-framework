import { asciiHash } from "./ascii-ground";
import { hashKey } from "./critter-sprites";

const GRAINS = "   ··::░░▒";

export function digitalSand(identity: string): string {
  const seed = hashKey(identity);
  const pick = (salt: number) => asciiHash(seed, salt);
  const kind = seed % 3;
  const phase = pick(1) * Math.PI * 2;
  const frequency = (Math.PI * 2) / (7 + 3 * pick(2));
  const stretch = 1.5 + 0.4 * pick(3);
  const slope = 0.23 + 0.24 * pick(4);
  const cx = kind === 1 ? pick(5) * 6 : 10 + pick(5) * 7;
  const cy = kind === 1 ? pick(6) * 4 : 10 + pick(6) * 6;
  const twist = pick(7) < 0.5 ? -2 : 2;

  // Measure from the bottom right, in character widths, so ripples stay round.
  function wave(x: number, y: number): number {
    if (kind === 0) {
      const dune = y + slope * x + 2.6 * Math.sin(x / 6 + y / 10 + phase);
      return dune * frequency;
    }
    const radius = Math.hypot(x - cx, y - cy);
    const eddy = kind === 2 ? twist * Math.atan2(y - cy, x - cx) : 0;
    return radius * frequency + eddy;
  }

  const rows: string[] = [];
  for (let row = 19; row >= 0; row--) {
    let line = "";
    for (let x = 49; x >= 0; x--) {
      const crest = (0.5 + 0.5 * Math.cos(wave(x, row * stretch) + phase)) ** 2;
      const noise = pick(100 + row * 50 + x);
      line += GRAINS[Math.floor(crest * 6.5 + noise * 3.5)];
    }
    rows.push(line);
  }
  return rows.join("\n");
}
