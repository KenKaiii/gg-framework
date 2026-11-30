// GG Goals used to end a message with one spoken line, `[ken:face] line`, for
// the goal farm's dialogue box. The farm is gone and the prompt no longer asks
// for it, but older goal chats still hold such lines: the chat hides them.

/** Ken's ten faces, each for a kind of moment. */
export const KEN_FACES = [
  "neutral",
  "happy",
  "excited",
  "thinking",
  "focused",
  "surprised",
  "worried",
  "sad",
  "proud",
  "wink",
] as const;
export type KenFace = (typeof KEN_FACES)[number];

/** The most characters a spoken line keeps once cleaned. */
export const KEN_LINE_MAX = 140;

const FACE_SET: ReadonlySet<string> = new Set(KEN_FACES);

// `[ken:face] line` on its own line, at the end of a message (the prompt asks
// for the last line). Tolerant of backticks and stray spacing, and of a face
// GG Goals made up (it falls back to neutral).
const KEN_LINE = /(?:^|\n)[ \t]*`?\[ken:([a-z]+)\]`?[ \t]*([^\n]*)[ \t]*$/i;
// A stray marker anywhere else (live runs: one opened a message with it):
// never shown in the chat, its words kept.
const STRAY_MARKER = /(^|\n)[ \t]*`?\[ken:[a-z]+\]`?[ \t]*/gi;
// The fallback when no line ends the message: one that opens it (live run:
// GG Goals led its final summary with the line, so Ken said nothing).
const OPENING_KEN_LINE = /^[ \t]*`?\[ken:([a-z]+)\]`?[ \t]*([^\n]*)/i;

/**
 * Ken's spoken line at the end of a GG Goals message, if it has one, and the
 * message without it. The line is cleaned for the box: Markdown marks
 * dropped, whitespace collapsed, and clipped at a word to KEN_LINE_MAX.
 */
export function splitKenLine(text: string): {
  readonly body: string;
  readonly line: { readonly face: KenFace; readonly text: string } | null;
} {
  const match = KEN_LINE.exec(text.trimEnd());
  if (!match) {
    // An opening line is spoken too, but it reads as the message's first
    // sentence, so the chat keeps its words (only the marker goes).
    const opening = OPENING_KEN_LINE.exec(text.trimStart());
    return {
      body: text.replace(STRAY_MARKER, "$1"),
      line: opening ? spokenLine(opening[1], opening[2]) : null,
    };
  }
  const body = text.trimEnd().slice(0, match.index).trimEnd().replace(STRAY_MARKER, "$1");
  return { body, line: spokenLine(match[1], match[2]) };
}

function spokenLine(
  faceName: string | undefined,
  words: string | undefined,
): { readonly face: KenFace; readonly text: string } | null {
  const name = (faceName ?? "").toLowerCase();
  const face: KenFace = FACE_SET.has(name) ? (name as KenFace) : "neutral";
  const said = cleanLine(words ?? "");
  return said ? { face, text: said } : null;
}

/** The message as the chat shows it: Ken's spoken line taken out. */
export function stripKenLine(text: string): string {
  return splitKenLine(text).body;
}

/**
 * While a message streams, the start of a `[ken:` marker can arrive before
 * the rest; hide a trailing partial marker so it never flashes in the chat.
 */
export function hidePartialKenLine(text: string): string {
  const cut = /(?:^|\n)[ \t]*`?\[(?:k(?:e(?:n(?::[a-z]*)?)?)?)?$/i.exec(text);
  return cut ? text.slice(0, cut.index) : stripKenLine(text);
}

/** Markdown marks dropped and whitespace collapsed, for the box. */
function plainText(raw: string): string {
  return raw
    .replace(/`+/g, "")
    .replace(/\*\*|__|~~/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanLine(raw: string): string {
  return clipAtWord(plainText(raw), KEN_LINE_MAX);
}

function clipAtWord(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.-]+$/, "")}…`;
}
