// ascii.rest (npm ascii.rest@0.4.0), MIT, (c) 2026 bas3line; see LICENSE.

export interface PieceMeta {
  readonly name: string;
  readonly cols: number;
  readonly rows: number;
  readonly fps: number;
}

/** A piece's renderer: the frame at `t` seconds, as rows joined by newlines. */
export type Frame = (t: number) => string;
