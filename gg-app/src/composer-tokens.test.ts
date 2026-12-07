import { describe, expect, it } from "vitest";
import {
  commandSpans,
  filterByName,
  hoistCommand,
  inCodeFence,
  menuToken,
} from "./composer-tokens";

/** The token at the `|` in the text. */
function at(marked: string) {
  const caret = marked.indexOf("|");
  return menuToken(marked.replace("|", ""), caret);
}

describe("menuToken", () => {
  it("finds each trigger at the start or after whitespace", () => {
    expect(at("/rev|")).toEqual({ trigger: "/", query: "rev", from: 0, to: 4 });
    expect(at("please /rev|iew now")).toEqual({ trigger: "/", query: "rev", from: 7, to: 14 });
    expect(at("see @src/ap|")).toMatchObject({ trigger: "@", query: "src/ap", from: 4 });
    expect(at("use $ui-d|")).toMatchObject({ trigger: "$", query: "ui-d", from: 4 });
    expect(at("(@a|")).toMatchObject({ trigger: "@", query: "a" });
    expect(at("> /x|")).toMatchObject({ trigger: "/", query: "x" });
  });

  it("opens on a bare trigger", () => {
    expect(at("@|")).toEqual({ trigger: "@", query: "", from: 0, to: 1 });
    expect(at("a\n/|")).toEqual({ trigger: "/", query: "", from: 2, to: 3 });
  });

  it("ignores triggers inside a word or a path", () => {
    expect(at("me@mail|")).toBeNull();
    expect(at("src/app|")).toBeNull();
    expect(at("/usr/bin|")).toBeNull();
    expect(at("a/b|")).toBeNull();
    expect(at("/rev |")).toBeNull();
  });

  it("treats $ and a digit as a price", () => {
    expect(at("costs $5|")).toBeNull();
    expect(at("costs $|5")).toBeNull();
  });

  it("never opens inside a code fence", () => {
    expect(at("```\n/rev|")).toBeNull();
    expect(at("```ts\nx @a|")).toBeNull();
    expect(at("```\ncode\n```\n/rev|")).toMatchObject({ trigger: "/" });
    expect(at("inline ``` mid\n/rev|")).toMatchObject({ trigger: "/" });
  });
});

describe("inCodeFence", () => {
  it("counts only fences at a line's start", () => {
    expect(inCodeFence("  ```\nx", 7)).toBe(true);
    expect(inCodeFence("a ```\nx", 7)).toBe(false);
  });
});

describe("filterByName", () => {
  const list = [
    { name: "preview", aliases: [] },
    { name: "review", aliases: ["rv"] },
    { name: "init", aliases: [] },
  ];
  it("puts names that start with the query before ones that contain it", () => {
    expect(filterByName(list, "rev").map((c) => c.name)).toEqual(["review", "preview"]);
    expect(filterByName(list, "RV").map((c) => c.name)).toEqual(["review"]);
    expect(filterByName(list, "")).toHaveLength(3);
    expect(filterByName(list, "zzz")).toEqual([]);
  });
});

const names = new Set(["review", "init"]);

describe("commandSpans", () => {
  it("finds known commands, not paths, unknown words or fenced ones", () => {
    expect(commandSpans("run /review, then /nope", names)).toEqual([
      { from: 4, to: 11, name: "review" },
    ]);
    expect(commandSpans("/review/x a/init", names)).toEqual([]);
    expect(commandSpans("```\n/review\n```", names)).toEqual([]);
  });
});

describe("hoistCommand", () => {
  it("moves a mid-sentence command to the front", () => {
    expect(hoistCommand("please /review the auth code", names)).toBe(
      "/review please the auth code",
    );
    expect(hoistCommand("check this /review", names)).toBe("/review check this");
    expect(hoistCommand("x\n/init", names)).toBe("/init x");
  });

  it("leaves leading commands and plain text alone", () => {
    expect(hoistCommand("/review now", names)).toBe("/review now");
    expect(hoistCommand("no command here", names)).toBe("no command here");
    expect(hoistCommand("see /etc/hosts", names)).toBe("see /etc/hosts");
  });
});
