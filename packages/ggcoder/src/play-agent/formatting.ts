/** The rich blocks GG Coder's chat draws: tables, mermaid, charts, static html and math. */
const RICH_BLOCKS = [
  "Replies render as rich Markdown in GG Coder. Use it when it says more than prose:",
  "- A table for structured facts. A feature comparison has three or more columns and exactly ✓ or — in each option cell.",
  "- A ```mermaid block for diagrams and flows.",
  "- To show numbers as a trend, share or ranking, draw a ```chart block instead of a table, list or text art, and don't repeat its values in a table:",
  "```chart",
  "type: bar",
  "title: Revenue",
  "unit: USD",
  "month,Web,App",
  "Jan,120,80",
  "Feb,140,95",
  "```",
  "  Types that draw: bar, line, area, pie. Options: title, unit (a currency code, %, or a word), stacked: true, horizontal: true. The first column holds labels or YYYY-MM-DD dates, then up to 8 number columns; a pie has one.",
  "- A ```html block shows as a static page: inline CSS, inline SVG and data: URLs only, no scripts and nothing loaded from the network.",
  "- Math in $…$ inline, or $$…$$ on lines of its own.",
];

/**
 * How Play agents format replies: the rich blocks, and `@name` shows as the
 * agent's face. The same rules for the captain and its coders; `self` is who's writing.
 */
export function playFormatting(self: string): string {
  return [
    "## Formatting",
    ...RICH_BLOCKS,
    `- Name agents as @name (you are @${self.replace(/[^\p{L}\p{N}_-]/gu, "")}): they show as their face.`,
  ].join("\n");
}

/** The same rich blocks for a Code session in the app (the terminal can't draw them). */
export const CODE_FORMATTING = ["## Formatting", ...RICH_BLOCKS].join("\n");
