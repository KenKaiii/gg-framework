// Types for studio-art.mjs, so the app's tests can import it.

export interface StudioPalette {
  readonly dark: Readonly<Record<string, string>>;
  readonly light: Readonly<Record<string, string>>;
  readonly sans: string;
}

export const APP_CSS: string;
export const CASCADIA: string;
export const WORDMARK_FONT: string;
export const DARK_TOKENS: readonly string[];
export const LIGHT_TOKENS: readonly string[];
export function studioPalette(css?: string): StudioPalette;
export function asciiHash(a: number, b: number): number;
export function groundText(cols: number): string;
export function cascadiaBase64(): string;
export function silhouetteSvg(id: string, size: number, color: string): string;
export function figletText(text: string, path?: string): string;
