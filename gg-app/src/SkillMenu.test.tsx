// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { SkillMenu } from "./SkillMenu";
import { appendSkills, parseSkills, SkillChips } from "./SkillChips";
import { appendReferencedFiles, parseReferencedFiles } from "./ReferencedFiles";

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(cleanup);

const SKILLS = [
  { name: "ui-design", description: "Use when styling a UI." },
  { name: "durable", description: "Use before touching stored data." },
];

describe("SkillMenu", () => {
  it("lists skills as options and picks one on click", () => {
    const onSelect = vi.fn();
    render(<SkillMenu skills={SKILLS} activeIndex={1} onSelect={onSelect} onHover={vi.fn()} />);
    expect(screen.getByRole("listbox", { name: "Skills" })).toBeTruthy();
    const options = screen.getAllByRole("option");
    expect(options[1]?.getAttribute("aria-selected")).toBe("true");
    fireEvent.click(screen.getByText("ui-design"));
    expect(onSelect).toHaveBeenCalledWith(SKILLS[0]);
  });

  it("says so when no skill matches", () => {
    render(
      <SkillMenu skills={[]} query="zz" activeIndex={0} onSelect={vi.fn()} onHover={vi.fn()} />,
    );
    expect(screen.getByText("No skills matching “zz”")).toBeTruthy();
  });
});

describe("SkillChips", () => {
  it("shows a removable chip per picked skill", () => {
    const onRemove = vi.fn();
    render(<SkillChips names={["ui-design"]} onRemove={onRemove} />);
    fireEvent.click(screen.getByRole("button", { name: "Remove skill ui-design" }));
    expect(onRemove).toHaveBeenCalledWith("ui-design");
  });
});

describe("appendSkills / parseSkills", () => {
  it("round-trips the skills after referenced files", () => {
    const sent = appendSkills(appendReferencedFiles("fix it", ["src/a.ts"]), ["ui-design"]);
    expect(sent).toContain("skill tool");
    const { text, skills } = parseSkills(sent);
    expect(skills).toEqual(["ui-design"]);
    expect(parseReferencedFiles(text)).toEqual({ text: "fix it", files: ["src/a.ts"] });
  });

  it("handles a skills-only prompt and leaves other text alone", () => {
    expect(parseSkills(appendSkills("", ["a", "b"]))).toEqual({ text: "", skills: ["a", "b"] });
    expect(parseSkills("plain words")).toEqual({ text: "plain words", skills: [] });
    expect(appendSkills("x", [])).toBe("x");
  });
});
