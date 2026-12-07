import { describe, expect, it } from "vitest";
import { MATH_DISPLAY, MATH_INLINE, markMath, markedMath, outsideMath } from "./chat-math";

const inline = (tex: string): string => `\`${MATH_INLINE}${tex}\``;
const display = (tex: string): string => `\`${MATH_DISPLAY}${tex}\``;

describe("markMath", () => {
  it("marks $…$, \\(…\\), $$…$$ and \\[…\\] in prose", () => {
    expect(markMath("Area is $\\pi r^2$ here")).toBe(`Area is ${inline("\\pi r^2")} here`);
    expect(markMath("so \\(a_1 + b_1\\) holds")).toBe(`so ${inline("a_1 + b_1")} holds`);
    expect(markMath("then $$x^2$$ and \\[y\\]")).toBe(`then ${display("x^2")} and ${display("y")}`);
  });

  it("follows the dollar rules: no inner space, no digit after, no escapes", () => {
    expect(markMath("costs $5 and $10 today")).toBe("costs $5 and $10 today");
    expect(markMath("a $ b $ c")).toBe("a $ b $ c");
    expect(markMath("price \\$4 and \\$5")).toBe("price \\$4 and \\$5");
    expect(markMath("$x$2")).toBe("$x$2");
  });

  it("leaves code spans and fences alone", () => {
    expect(markMath("run `echo $HOME $PATH` now")).toBe("run `echo $HOME $PATH` now");
    const fenced = "```sh\necho $a$b\n```";
    expect(markMath(fenced)).toBe(fenced);
    expect(markMath("1. step\n   ```sh\n   x=$y$\n   ```")).toContain("x=$y$");
  });

  it("turns a block that is only display math into a ```math fence", () => {
    expect(markMath("$$\n\\int_0^1 x\\,dx\n$$")).toBe("```math\n\\int_0^1 x\\,dx\n```");
    expect(markMath("\\[ E = mc^2 \\]")).toBe("```math\nE = mc^2\n```");
  });

  it("escapes pipes inside math in a table row", () => {
    expect(markMath("| norm | $|x|$ |")).toBe(`| norm | ${inline("\\|x\\|")} |`);
  });

  it("keeps a code span intact when TeX holds backticks", () => {
    expect(markMath("$a`b$")).toBe(`\`\`${MATH_INLINE}a\`b\`\``);
  });

  it("reads a marked span back", () => {
    expect(markedMath(`${MATH_INLINE}x`)).toEqual({ tex: "x", raw: "$x$", display: false });
    expect(markedMath(`${MATH_DISPLAY} y `)).toEqual({ tex: "y", raw: "$$y$$", display: true });
    expect(markedMath("plain")).toBeNull();
  });

  it("fixes literal \\n outside math only", () => {
    const fix = (text: string): string => text.replace(/\\n/g, "\n");
    expect(outsideMath(markMath("a\\nb $\\nabla f$"), fix)).toBe(`a\nb ${inline("\\nabla f")}`);
    expect(outsideMath("```math\n\\neq\n```", fix)).toBe("```math\n\\neq\n```");
  });
});
