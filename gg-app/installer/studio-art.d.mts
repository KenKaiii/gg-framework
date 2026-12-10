// Types for studio-art.mjs, so the app's tests can import it.

export interface StudioPalette {
  readonly dark: Readonly<Record<string, string>>;
  readonly light: Readonly<Record<string, string>>;
}

export interface CritterInks {
  readonly bead: string;
  readonly eye: string;
  readonly catchlight: string;
}

export const APP_CSS: string;
export const DARK_TOKENS: readonly string[];
export const LIGHT_TOKENS: readonly string[];
export function studioPalette(css?: string): StudioPalette;
export function tintRgb(tint: string): string;
export function beadGradient(id: string, rgb: string): string;
export function dotCritterSvg(
  critter: { body: string; ears: string; eyes: string; tint: string },
  x: number,
  y: number,
  size: number,
  inks: CritterInks,
): string;
