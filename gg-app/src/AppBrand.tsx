import { FACE } from "./boot-face";

/** The launch splash's bead face as a mask of round dots, one per bead. */
export const FACE_MASK = (() => {
  const dots = FACE.flatMap((row, y) =>
    [...row].map((c, x) => (c === "#" ? `<circle cx="${x + 0.5}" cy="${y + 0.5}" r=".42"/>` : "")),
  ).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${FACE[0].length} ${FACE.length}">${dots}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
})();

/** The product name in plain text, led by the splash's face with its band of light. */
export function AppBrand({
  name,
  reserve,
}: {
  readonly name: string;
  /** Other names this spot shows: it keeps the widest one's width, so what follows never moves. */
  readonly reserve?: readonly string[];
}): React.ReactElement {
  return (
    <b className="app-brand">
      <span
        className="app-brand-mark"
        aria-hidden="true"
        style={{ "--brand-mask": FACE_MASK } as React.CSSProperties}
      />
      <span className="app-brand-name">
        {reserve
          ?.filter((other) => other !== name)
          .map((other) => (
            <span key={other} className="app-brand-hold" aria-hidden="true">
              {other}
            </span>
          ))}
        <span>{name}</span>
      </span>
    </b>
  );
}
