/** The rich blocks GG Coder's chat draws: tables, mermaid, charts, static html and math. */
const RICH_BLOCKS = [
  "Use rich Markdown where clearer:",
  "- Tables for facts; feature comparisons: 3+ columns, exactly ✓ or — in each option cell.",
  "- A ```mermaid block for diagrams and flows.",
  "- For trends, shares or rankings draw a ```chart block; don't repeat its values in a table:",
  "```chart",
  "type: bar",
  "title: Revenue",
  "unit: USD",
  "month,Web,App",
  "Jan,120,80",
  "Feb,140,95",
  "```",
  "  Types that draw: bar, line, area, pie. Options: title, unit (currency code, %, word), stacked: true, horizontal: true. Labels or YYYY-MM-DD first, then 1–8 numeric columns (pie: 1).",
  "- A ```html block shows as a static page: inline CSS, inline SVG and data: URLs only, no scripts and nothing loaded from the network.",
  "- Math in $…$ inline, $$…$$ on separate lines.",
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
