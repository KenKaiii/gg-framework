// Types for studio-art.mjs, so the app's tests can import it.

export interface StudioPalette {
  readonly dark: Readonly<Record<string, string>>;
  readonly light: Readonly<Record<string, string>>;
}

export const APP_CSS: string;
export const DARK_TOKENS: readonly string[];
export const LIGHT_TOKENS: readonly string[];
export function studioPalette(css?: string): StudioPalette;
export function installerImages(): { wave: string; face: string };
