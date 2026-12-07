import { asciiFluidStyle, asciiStyle } from "./ascii-metrics";
import type { TerrainId } from "./terrain";
import { TERRAINS } from "./terrain";

/** A terrain's two rows of ASCII ground, each in its own Play colour. Decorative. */
export function TerrainGround({
  text,
  terrain,
  cw,
  fluidCols,
}: {
  /** terrainText output, or a frame of it rising (risingGround). */
  readonly text: string;
  readonly terrain: TerrainId;
  readonly cw: number;
  /** Shrink with the container like a phrase of this many columns (asciiFluidStyle). */
  readonly fluidCols?: number;
}): React.ReactElement {
  const t = TERRAINS[terrain];
  const [top = "", under = ""] = text.split("\n");
  return (
    <pre
      className="ascii ground"
      data-terrain={terrain}
      style={fluidCols ? asciiFluidStyle(cw, fluidCols) : asciiStyle(cw)}
    >
      <span className="ground-top" style={{ color: `var(--play-${t.topInk})` }}>
        {top}
      </span>
      {"\n"}
      <span className="ground-under" style={{ color: `var(--play-${t.underInk})` }}>
        {under}
      </span>
    </pre>
  );
}
