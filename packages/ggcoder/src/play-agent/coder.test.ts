import { describe, expect, it } from "vitest";
import { CODER_RISKY_STEPS, coderPromptTail } from "./coder.js";
import { CODE_FORMATTING } from "./formatting.js";

describe("Play coder", () => {
  it("names its project, channel and captain, and the risky-step rule", () => {
    const tail = coderPromptTail("/work/site", { name: "web" }, "Kapitan");
    expect(tail).toContain("coder for site (/work/site)");
    expect(tail).toContain("#web");
    expect(tail).toContain("Kapitan, the channel's captain, started this session for one job");
    expect(tail).toContain("It goes to Kapitan, not to the user");
    for (const step of CODER_RISKY_STEPS) expect(tail).toContain(step);
    // A job asking for a risky step still stops for the user (regression: a coder installed chalk unasked).
    expect(tail).toContain("even when the job asks for them");
    // Allowed steps run without asking, so the coder shouldn't ask first itself.
    expect(tail).toContain("may already allow some for this job or channel");
    expect(tail).toContain("Never present a risky step as done unless it ran");
  });

  it("knows it's a fresh session and checks before claiming", () => {
    const tail = coderPromptTail("/work/site", { name: "web" }, "Kapitan");
    expect(tail).toContain("you remember nothing from earlier jobs");
    expect(tail).toContain("Check before you say something is done");
    expect(tail).toContain("## Formatting");
    expect(tail).toContain("draw a ```chart block");
    expect(tail).toContain("A ```mermaid block");
    expect(tail).toContain("you are @site");
  });
});

describe("CODE_FORMATTING", () => {
  it("tells an app Code session its html and chart blocks draw, without Play's @name faces", () => {
    expect(CODE_FORMATTING).toContain("## Formatting");
    expect(CODE_FORMATTING).toContain("A ```html block shows as a static page");
    expect(CODE_FORMATTING).toContain("```chart");
    expect(CODE_FORMATTING).not.toContain("@name");
  });
});
